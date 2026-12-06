use super::types::AppError;
use mdns_sd::{ServiceDaemon, ServiceEvent};
use std::{
    collections::{BTreeMap, BTreeSet},
    time::{Duration, Instant},
};

pub fn discover() -> Result<Vec<String>, AppError> {
    let daemon = ServiceDaemon::new().map_err(AppError::io)?;
    let mut addresses = BTreeMap::new();
    for (scheme, service) in [("ipp", "_ipp._tcp.local."), ("ipps", "_ipps._tcp.local.")] {
        let events = daemon.browse(service).map_err(AppError::io)?;
        let deadline = Instant::now() + Duration::from_millis(900);
        while let Ok(event) = events.recv_deadline(deadline) {
            let ServiceEvent::ServiceResolved(info) = event else {
                continue;
            };
            if let Some(path) = info
                .get_property_val_str("rp")
                .filter(|path| !path.trim_matches('/').is_empty())
            {
                let uri = format!(
                    "{scheme}://{}:{}/{}",
                    info.get_hostname().trim_end_matches('.'),
                    info.get_port(),
                    path.trim_start_matches('/')
                );
                let id = info
                    .get_property_val_str("UUID")
                    .filter(|x| !x.is_empty())
                    .unwrap_or(&uri);
                addresses.entry(id.to_ascii_lowercase()).or_insert(uri);
            }
        }
        let _ = daemon.stop_browse(service);
    }
    let _ = daemon.shutdown();
    Ok(addresses
        .into_values()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect())
}
