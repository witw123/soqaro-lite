use crate::protocol::{DiscoveredSyncHost, SYNC_ROOM_MDNS_SERVICE_TYPE};
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr};
use std::time::{Duration, Instant};

pub fn get_lan_ipv4_addresses() -> Vec<Ipv4Addr> {
    let Ok(ifaces) = if_addrs::get_if_addrs() else {
        return Vec::new();
    };
    let mut preferred = Vec::new();
    let mut fallback = Vec::new();

    for iface in ifaces {
        if iface.is_loopback() {
            continue;
        }
        let IpAddr::V4(ip) = iface.addr.ip() else {
            continue;
        };
        if ip.is_link_local() || ip.is_unspecified() {
            continue;
        }
        let lower_name = iface.name.to_lowercase();
        let is_virtual = lower_name.contains("vethernet")
            || lower_name.contains("hyper-v")
            || lower_name.contains("vmware")
            || lower_name.contains("virtualbox")
            || lower_name.contains("wsl")
            || lower_name.contains("docker");
        if is_virtual {
            fallback.push(ip);
        } else {
            preferred.push(ip);
        }
    }

    preferred.extend(fallback);
    let mut deduped = Vec::new();
    for ip in preferred {
        if !deduped.contains(&ip) {
            deduped.push(ip);
        }
    }
    deduped
}

pub struct MdnsAdvertiser {
    daemon: ServiceDaemon,
    fullname: String,
    instance_name: String,
    host_label: String,
    ips: Vec<IpAddr>,
    port: u16,
}

impl MdnsAdvertiser {
    pub fn start(
        room_id: &str,
        room_name: &str,
        join_code: &str,
        port: u16,
        member_count: usize,
        now_playing: Option<&str>,
    ) -> Result<Self, String> {
        let daemon = ServiceDaemon::new().map_err(|e| format!("failed to start mDNS daemon: {e}"))?;
        let lan_ips = get_lan_ipv4_addresses();
        let ips: Vec<IpAddr> = if lan_ips.is_empty() {
            vec![IpAddr::V4(Ipv4Addr::LOCALHOST)]
        } else {
            lan_ips.into_iter().map(IpAddr::V4).collect()
        };

        let short_id: String = room_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .take(10)
            .collect();
        let instance_name = format!("soqaro-{}", if short_id.is_empty() { "room" } else { &short_id });
        let host_label = format!("{instance_name}.local.");

        let properties = build_txt_properties(room_name, join_code, member_count, now_playing);
        let service_info = ServiceInfo::new(
            SYNC_ROOM_MDNS_SERVICE_TYPE,
            &instance_name,
            &host_label,
            ips.as_slice(),
            port,
            Some(properties),
        )
        .map_err(|e| format!("failed to construct mDNS ServiceInfo: {e}"))?;

        let fullname = service_info.get_fullname().to_owned();
        daemon
            .register(service_info)
            .map_err(|e| format!("failed to register mDNS service: {e}"))?;

        Ok(Self {
            daemon,
            fullname,
            instance_name,
            host_label,
            ips,
            port,
        })
    }

    pub fn update_txt(
        &self,
        room_name: &str,
        join_code: &str,
        member_count: usize,
        now_playing: Option<&str>,
    ) {
        let properties = build_txt_properties(room_name, join_code, member_count, now_playing);
        if let Ok(info) = ServiceInfo::new(
            SYNC_ROOM_MDNS_SERVICE_TYPE,
            &self.instance_name,
            &self.host_label,
            self.ips.as_slice(),
            self.port,
            Some(properties),
        ) {
            let _ = self.daemon.register(info);
        }
    }

    pub fn stop(self) {
        let _ = self.daemon.unregister(&self.fullname);
        let _ = self.daemon.shutdown();
    }
}

fn build_txt_properties(
    room_name: &str,
    join_code: &str,
    member_count: usize,
    now_playing: Option<&str>,
) -> HashMap<String, String> {
    let mut props = HashMap::new();
    props.insert("room".to_owned(), room_name.chars().take(60).collect());
    props.insert("code".to_owned(), join_code.to_owned());
    props.insert("members".to_owned(), member_count.to_string());
    props.insert("version".to_owned(), "1".to_owned());
    if let Some(np) = now_playing {
        props.insert("now_playing".to_owned(), np.chars().take(80).collect());
    }
    props
}

pub fn discover_lan_hosts(timeout_ms: u64) -> Result<Vec<DiscoveredSyncHost>, String> {
    let daemon = ServiceDaemon::new().map_err(|e| format!("failed to create mDNS browser: {e}"))?;
    let receiver = daemon
        .browse(SYNC_ROOM_MDNS_SERVICE_TYPE)
        .map_err(|e| format!("failed to browse mDNS service: {e}"))?;

    let deadline = Instant::now() + Duration::from_millis(timeout_ms.clamp(300, 6_000));
    let mut discovered: HashMap<String, DiscoveredSyncHost> = HashMap::new();

    while Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match receiver.recv_timeout(remaining.min(Duration::from_millis(150))) {
            Ok(ServiceEvent::ServiceResolved(info)) => {
                let Some(ipv4) = info
                    .get_addresses_v4()
                    .into_iter()
                    .find(|ip| !ip.is_loopback() && !ip.is_link_local())
                    .or_else(|| info.get_addresses_v4().into_iter().next())
                else {
                    continue;
                };
                let port = info.get_port();
                let room_name = info
                    .get_property_val_str("room")
                    .unwrap_or("局域网一起听房间")
                    .to_owned();
                let join_code = info
                    .get_property_val_str("code")
                    .unwrap_or("")
                    .to_owned();
                let member_count = info
                    .get_property_val_str("members")
                    .and_then(|v| v.parse::<usize>().ok())
                    .unwrap_or(1);
                let now_playing = info
                    .get_property_val_str("now_playing")
                    .filter(|s| !s.is_empty())
                    .map(ToOwned::to_owned);

                let host_str = ipv4.to_string();
                let id = info.get_fullname().to_owned();
                discovered.insert(
                    id.clone(),
                    DiscoveredSyncHost {
                        id,
                        room_name,
                        join_code,
                        host: host_str.clone(),
                        port,
                        url: format!("http://{host_str}:{port}"),
                        member_count,
                        now_playing,
                    },
                );
            }
            Ok(ServiceEvent::ServiceRemoved(_, fullname)) => {
                discovered.remove(&fullname);
            }
            Ok(_) => {}
            Err(_) => {}
        }
    }

    let _ = daemon.stop_browse(SYNC_ROOM_MDNS_SERVICE_TYPE);
    let _ = daemon.shutdown();

    let mut hosts: Vec<DiscoveredSyncHost> = discovered.into_values().collect();
    hosts.sort_by(|a, b| a.room_name.cmp(&b.room_name));
    Ok(hosts)
}
