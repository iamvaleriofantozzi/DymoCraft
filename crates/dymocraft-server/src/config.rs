use clap::Parser;
use std::path::PathBuf;

#[derive(Debug, Clone, Parser)]
#[command(name = "dymocraft-server", about = "DymoCraft LAN print & WebApp server")]
pub struct ServerConfig {
    /// Bind address
    #[arg(long, env = "DYMOCRAFT_HOST", default_value = "0.0.0.0")]
    pub host: String,

    /// HTTP listen port (default 80 for http://dymocraft.local)
    #[arg(long, env = "DYMOCRAFT_PORT", default_value_t = 80)]
    pub port: u16,

    /// Enable WebApp static UI (default: true). Set DYMOCRAFT_WEB_UI=false or pass --no-web-ui to disable.
    #[arg(long, env = "DYMOCRAFT_WEB_UI", default_value_t = true, action = clap::ArgAction::Set)]
    pub web_ui: bool,

    /// Convenience flag to disable the WebApp UI (overrides --web-ui / DYMOCRAFT_WEB_UI)
    #[arg(long, default_value_t = false)]
    pub no_web_ui: bool,

    /// Directory containing built Vite frontend assets (dist/)
    #[arg(long, env = "DYMOCRAFT_STATIC_DIR", default_value = "./dist")]
    pub static_dir: PathBuf,

    /// Directory for persistent server data (offsets.config.json)
    #[arg(long, env = "DYMOCRAFT_DATA_DIR", default_value = "/var/lib/dymocraft")]
    pub data_dir: PathBuf,
}

impl ServerConfig {
    pub fn web_ui_enabled(&self) -> bool {
        self.web_ui && !self.no_web_ui
    }
}
