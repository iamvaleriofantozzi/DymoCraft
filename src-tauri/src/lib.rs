mod config;
mod documents;
mod image_ops;
mod print;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            documents::open_document,
            documents::save_document,
            documents::save_pdf,
            image_ops::remove_image_background,
            print::list_destinations,
            print::discover_destinations,
            print::add_destination,
            print::submit_print_job,
            print::advance_label,
            print::get_print_job,
            print::cancel_print_job,
            config::load_offset_config,
            config::save_offset_config,
            config::export_offset_config,
            config::import_offset_config
        ])
        .run(tauri::generate_context!())
        .expect("DymoCraft could not start");
}
