use std::ffi::CStr;
use std::os::raw::c_char;

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn dymocraft_remove_background(
        input_data: *const u8,
        input_len: usize,
        out_data: *mut *mut u8,
        out_len: *mut usize,
        err_buf: *mut c_char,
        err_buf_len: usize,
    ) -> i32;
    fn dymocraft_free_buffer(ptr: *mut u8);
}

#[cfg(target_os = "macos")]
pub fn remove_background_bytes(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.is_empty() {
        return Err("Immagine vuota.".into());
    }
    let mut out_ptr: *mut u8 = std::ptr::null_mut();
    let mut out_len: usize = 0;
    let mut err_buf = [0 as c_char; 512];

    let status = unsafe {
        dymocraft_remove_background(
            bytes.as_ptr(),
            bytes.len(),
            &mut out_ptr,
            &mut out_len,
            err_buf.as_mut_ptr(),
            err_buf.len(),
        )
    };

    if status != 0 || out_ptr.is_null() || out_len == 0 {
        if !out_ptr.is_null() {
            unsafe { dymocraft_free_buffer(out_ptr) };
        }
        let msg = unsafe { CStr::from_ptr(err_buf.as_ptr()) }
            .to_string_lossy()
            .trim()
            .to_string();
        return Err(if msg.is_empty() {
            "Impossibile rimuovere lo sfondo.".into()
        } else {
            msg
        });
    }

    let result = unsafe { std::slice::from_raw_parts(out_ptr, out_len).to_vec() };
    unsafe { dymocraft_free_buffer(out_ptr) };
    Ok(result)
}

#[cfg(not(target_os = "macos"))]
pub fn remove_background_bytes(_bytes: &[u8]) -> Result<Vec<u8>, String> {
    Err("La rimozione dello sfondo è supportata solo su macOS.".into())
}

#[tauri::command]
pub async fn remove_image_background(bytes: Vec<u8>) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || remove_background_bytes(&bytes))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_empty_input() {
        let err = remove_background_bytes(&[]).unwrap_err();
        assert!(!err.is_empty());
    }
}
