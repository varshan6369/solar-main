//! Helios 64-bit Floating-Origin & N-Body Physics Kernel (Rust C-ABI twin).
//!
//! Compile locally with `./build-wasm.sh` (or:
//!   cargo build --target wasm32-unknown-unknown --release
//! ) to produce a drop-in replacement for `public/wasm/helios_physics.wasm`.
//!
//! Shares the exact binary memory layout and export table with
//! `src/engine/wasm/physicsKernel.as.ts` and `src/engine/sharedMemoryBridge.ts`.

const G_CONST: f64 = 6.67430e-11;
const SOFTENING_SQ_M: f64 = 1.0e12;
const BODY_F64_STRIDE: usize = 8; // [x, y, z, vx, vy, vz, mass, radius]
const BODY_F32_STRIDE: usize = 8; // [relX, relY, relZ, radiusScaled, velX, velY, velZ, massLog]

#[repr(C)]
struct AbiPointers {
    header_ptr: *mut i32,
    cam_ptr: *mut f64,
    bodies_f64_ptr: *mut f64,
    bodies_f32_ptr: *mut f32,
    max_bodies: usize,
}

static mut ABI: AbiPointers = AbiPointers {
    header_ptr: core::ptr::null_mut(),
    cam_ptr: core::ptr::null_mut(),
    bodies_f64_ptr: core::ptr::null_mut(),
    bodies_f32_ptr: core::ptr::null_mut(),
    max_bodies: 0,
};

#[no_mangle]
pub unsafe extern "C" fn configureAbi(
    header_byte_offset: usize,
    cam_byte_offset: usize,
    bodies_f64_byte_offset: usize,
    bodies_f32_byte_offset: usize,
    capacity: i32,
) {
    ABI.header_ptr = header_byte_offset as *mut i32;
    ABI.cam_ptr = cam_byte_offset as *mut f64;
    ABI.bodies_f64_ptr = bodies_f64_byte_offset as *mut f64;
    ABI.bodies_f32_ptr = bodies_f32_byte_offset as *mut f32;
    ABI.max_bodies = capacity.max(0) as usize;
}

#[no_mangle]
pub unsafe extern "C" fn stepNBodyVerlet(body_count: i32, dt_sec: f64) -> i32 {
    let n = (body_count.max(0) as usize).min(ABI.max_bodies);
    if n == 0 || !dt_sec.is_finite() || dt_sec <= 0.0 || ABI.bodies_f64_ptr.is_null() {
        return 0;
    }
    let buf = core::slice::from_raw_parts_mut(ABI.bodies_f64_ptr, n * BODY_F64_STRIDE);
    let half_dt = 0.5 * dt_sec;

    // 1. Half-kick + drift for every body
    for i in 0..n {
        let o = i * BODY_F64_STRIDE;
        let (x, y, z) = (buf[o], buf[o + 1], buf[o + 2]);
        let (mut ax, mut ay, mut az) = (0.0, 0.0, 0.0);
        for j in 0..n {
            if i == j {
                continue;
            }
            let oj = j * BODY_F64_STRIDE;
            let dx = buf[oj] - x;
            let dy = buf[oj + 1] - y;
            let dz = buf[oj + 2] - z;
            let dist_sq = dx * dx + dy * dy + dz * dz + SOFTENING_SQ_M;
            let inv_d = dist_sq.sqrt().recip();
            let s = G_CONST * buf[oj + 6] * inv_d * inv_d * inv_d;
            ax += dx * s;
            ay += dy * s;
            az += dz * s;
        }
        buf[o + 3] += ax * half_dt;
        buf[o + 4] += ay * half_dt;
        buf[o + 5] += az * half_dt;
        buf[o] += buf[o + 3] * dt_sec;
        buf[o + 1] += buf[o + 4] * dt_sec;
        buf[o + 2] += buf[o + 5] * dt_sec;
    }

    // 2. Second half-kick at updated positions + broadphase collision count
    let mut collisions = 0i32;
    for i in 0..n {
        let o = i * BODY_F64_STRIDE;
        let (x, y, z, ri) = (buf[o], buf[o + 1], buf[o + 2], buf[o + 7]);
        let (mut ax, mut ay, mut az) = (0.0, 0.0, 0.0);
        for j in 0..n {
            if i == j {
                continue;
            }
            let oj = j * BODY_F64_STRIDE;
            let dx = buf[oj] - x;
            let dy = buf[oj + 1] - y;
            let dz = buf[oj + 2] - z;
            let d2 = dx * dx + dy * dy + dz * dz;
            let r_sum = ri + buf[oj + 7];
            if j > i && d2 <= r_sum * r_sum {
                collisions += 1;
            }
            let inv_d = (d2 + SOFTENING_SQ_M).sqrt().recip();
            let s = G_CONST * buf[oj + 6] * inv_d * inv_d * inv_d;
            ax += dx * s;
            ay += dy * s;
            az += dz * s;
        }
        buf[o + 3] += ax * half_dt;
        buf[o + 4] += ay * half_dt;
        buf[o + 5] += az * half_dt;
    }
    collisions
}

#[no_mangle]
pub unsafe extern "C" fn packCameraRelativeSlots(body_count: i32, meters_per_unit: f64) {
    let n = (body_count.max(0) as usize).min(ABI.max_bodies);
    if n == 0
        || !meters_per_unit.is_finite()
        || meters_per_unit <= 0.0
        || ABI.cam_ptr.is_null()
        || ABI.bodies_f64_ptr.is_null()
        || ABI.bodies_f32_ptr.is_null()
    {
        return;
    }
    let inv = 1.0 / meters_per_unit;
    let cam = core::slice::from_raw_parts(ABI.cam_ptr, 3);
    let src = core::slice::from_raw_parts(ABI.bodies_f64_ptr, n * BODY_F64_STRIDE);
    let dst = core::slice::from_raw_parts_mut(ABI.bodies_f32_ptr, n * BODY_F32_STRIDE);

    for i in 0..n {
        let o64 = i * BODY_F64_STRIDE;
        let o32 = i * BODY_F32_STRIDE;
        dst[o32] = ((src[o64] - cam[0]) * inv) as f32;
        dst[o32 + 1] = ((src[o64 + 1] - cam[1]) * inv) as f32;
        dst[o32 + 2] = ((src[o64 + 2] - cam[2]) * inv) as f32;
        dst[o32 + 3] = (src[o64 + 7] * inv) as f32;
        dst[o32 + 4] = (src[o64 + 3] * inv) as f32;
        dst[o32 + 5] = (src[o64 + 4] * inv) as f32;
        dst[o32 + 6] = (src[o64 + 5] * inv) as f32;
        dst[o32 + 7] = if src[o64 + 6] > 1.0 {
            src[o64 + 6].log10() as f32
        } else {
            0.0
        };
    }
}

#[no_mangle]
pub unsafe extern "C" fn recenterWorldOrigin(dx: f64, dy: f64, dz: f64, body_count: i32) {
    let n = (body_count.max(0) as usize).min(ABI.max_bodies);
    if n == 0
        || !dx.is_finite()
        || !dy.is_finite()
        || !dz.is_finite()
        || ABI.bodies_f64_ptr.is_null()
        || ABI.cam_ptr.is_null()
    {
        return;
    }
    let bodies = core::slice::from_raw_parts_mut(ABI.bodies_f64_ptr, n * BODY_F64_STRIDE);
    for i in 0..n {
        let o = i * BODY_F64_STRIDE;
        bodies[o] -= dx;
        bodies[o + 1] -= dy;
        bodies[o + 2] -= dz;
    }
    let cam = core::slice::from_raw_parts_mut(ABI.cam_ptr, 3);
    cam[0] -= dx;
    cam[1] -= dy;
    cam[2] -= dz;
}

#[no_mangle]
pub extern "C" fn computeLogDepthCoeff(far_plane_units: f64) -> f64 {
    let safe_far = if far_plane_units > 1.0 {
        far_plane_units
    } else {
        1.0
    };
    1.0 / (safe_far + 1.0).log2()
}

#[no_mangle]
pub extern "C" fn proceduralHeightSample(x: f64, y: f64, z: f64, seed: u32) -> f64 {
    let mut n: u32 = ((x * 374761393.0) as i32 as u32)
        ^ ((y * 668265263.0) as i32 as u32)
        ^ ((z * 2147483647.0) as i32 as u32)
        ^ seed.wrapping_mul(1442695041);
    n = (n ^ (n >> 13)).wrapping_mul(1274126177);
    n ^= n >> 16;
    ((n & 0x00ff_ffff) as f64) / 16_777_215.0
}

#[no_mangle]
pub unsafe extern "C" fn computeTotalEnergy(body_count: i32) -> f64 {
    let n = (body_count.max(0) as usize).min(ABI.max_bodies);
    if n == 0 || ABI.bodies_f64_ptr.is_null() {
        return 0.0;
    }
    let bodies = core::slice::from_raw_parts(ABI.bodies_f64_ptr, n * BODY_F64_STRIDE);
    let mut kinetic = 0.0;
    let mut potential = 0.0;
    for i in 0..n {
        let oi = i * BODY_F64_STRIDE;
        let mi = bodies[oi + 6];
        let (vx, vy, vz) = (bodies[oi + 3], bodies[oi + 4], bodies[oi + 5]);
        kinetic += 0.5 * mi * (vx * vx + vy * vy + vz * vz);
        let (xi, yi, zi) = (bodies[oi], bodies[oi + 1], bodies[oi + 2]);
        for j in (i + 1)..n {
            let oj = j * BODY_F64_STRIDE;
            let dx = bodies[oj] - xi;
            let dy = bodies[oj + 1] - yi;
            let dz = bodies[oj + 2] - zi;
            let dist = (dx * dx + dy * dy + dz * dz + SOFTENING_SQ_M).sqrt();
            potential -= (G_CONST * mi * bodies[oj + 6]) / dist;
        }
    }
    kinetic + potential
}

#[no_mangle]
pub unsafe extern "C" fn getHeaderPtr() -> usize {
    ABI.header_ptr as usize
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verlet_energy_conservation_and_recenter_parity() {
        let mut header = [0i32; 16];
        let mut cam = [0.0f64; 8];
        let mut f64_buf = [0.0f64; 2 * BODY_F64_STRIDE];
        let mut f32_buf = [0.0f32; 2 * BODY_F32_STRIDE];

        let au = 149_597_870_700.0;
        let v_earth = (G_CONST * 1.98847e30 / au).sqrt();
        f64_buf[6] = 1.98847e30;
        f64_buf[7] = 6.9634e8;
        f64_buf[BODY_F64_STRIDE] = au;
        f64_buf[BODY_F64_STRIDE + 4] = v_earth;
        f64_buf[BODY_F64_STRIDE + 6] = 5.97219e24;
        f64_buf[BODY_F64_STRIDE + 7] = 6.371e6;
        cam[0] = au + 1000.0;

        unsafe {
            configureAbi(
                header.as_mut_ptr() as usize,
                cam.as_mut_ptr() as usize,
                f64_buf.as_mut_ptr() as usize,
                f32_buf.as_mut_ptr() as usize,
                2,
            );
            packCameraRelativeSlots(2, 1.0);
            assert_eq!(f32_buf[BODY_F32_STRIDE], -1000.0);

            let e0 = computeTotalEnergy(2);
            for _ in 0..365 {
                assert_eq!(stepNBodyVerlet(2, 86_400.0), 0);
            }
            let e1 = computeTotalEnergy(2);
            assert!(((e1 - e0) / e0).abs() < 1e-3);

            recenterWorldOrigin(au, 0.0, 0.0, 2);
            packCameraRelativeSlots(2, 1.0);
            assert!((f64_buf[0] + au).abs() < 1e-3);
        }

        let h1 = proceduralHeightSample(1.5, 2.5, 3.5, 42);
        let h2 = proceduralHeightSample(1.5, 2.5, 3.5, 42);
        assert_eq!(h1, h2);
        assert!((0.0..=1.0).contains(&h1));
        assert!((computeLogDepthCoeff(1e9) - 1.0 / (1e9_f64 + 1.0).log2()).abs() < 1e-12);
    }
}
