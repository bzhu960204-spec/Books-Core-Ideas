package com.bookscoreideas.config;

import com.bookscoreideas.service.UsbBridgeService;
import com.bookscoreideas.web.MobileSyncFilter;
import com.bookscoreideas.web.MobileSyncGuard;
import org.apache.catalina.connector.Connector;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.core.Ordered;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.SocketException;
import java.net.URLEncoder;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Mobile sync (doc/mobile-app/plan.md §6), off unless {@code app.mobile-sync.port} is set
 * (start-prod.ps1 -MobileSync). Then a second connector listens on that port on every
 * network adapter, while the main connector stays on {@code server.address} (127.0.0.1,
 * SEC-03). {@link MobileSyncFilter} limits the second port to the sync endpoints (reads, plus
 * the phone's edits to saved passages) and the pairing code.
 * <p>
 * With {@code app.mobile-sync.address=127.0.0.1} (start-prod.ps1 -UsbOnly) the sync port stays
 * on this machine too, and only a phone on the USB cable reaches it ({@link UsbBridgeService},
 * on unless {@code app.mobile-sync.usb=false}).
 */
@Configuration
public class MobileSyncConfig {

    private static final Logger log = LoggerFactory.getLogger(MobileSyncConfig.class);
    public static final String PAIRING_SCHEME = "bci-sync";
    /** The phone's own address, which {@code adb reverse} maps to this computer's sync port. */
    public static final String USB_HOST = "127.0.0.1";
    // Adapters of virtual machines, containers and VPNs, whose addresses a phone on the Wi-Fi cannot reach.
    private static final Pattern VIRTUAL = Pattern.compile(
            "(?i)virtual|vmware|vbox|hyper-v|vethernet|docker|wsl|loopback|bluetooth|tap-|tun|vpn|zerotier|tailscale|npcap");
    private static final Pattern WIRELESS = Pattern.compile("(?i)wi-?fi|wlan|wireless|802\\.11");

    @Bean
    public MobileSyncGuard mobileSyncGuard(@Value("${app.mobile-sync.port:0}") int port,
                                           @Value("${app.mobile-sync.token:}") String token) {
        return new MobileSyncGuard(port, token, Clock.systemUTC());
    }

    @Bean
    public WebServerFactoryCustomizer<TomcatServletWebServerFactory> mobileSyncConnector(
            MobileSyncGuard guard, @Value("${app.mobile-sync.address:0.0.0.0}") String address) {
        return factory -> {
            if (!guard.enabled()) return;
            Connector connector = new Connector();
            connector.setPort(guard.port());
            connector.setProperty("address", address);
            factory.addAdditionalConnectors(connector);
        };
    }

    @Bean
    public UsbBridgeService usbBridgeService(MobileSyncGuard guard,
                                             @Value("${app.mobile-sync.usb:true}") boolean usb,
                                             @Value("${app.mobile-sync.adb-path:}") String adbPath) {
        return new UsbBridgeService(guard.enabled() && usb, guard.port(), adbPath);
    }

    /** Whether the sync port answers the local network, not only the USB cable. */
    public static boolean onNetwork(String address) {
        try {
            return !InetAddress.getByName(address).isLoopbackAddress();
        } catch (UnknownHostException e) {
            return true;
        }
    }

    /**
     * What the pairing QR code holds: {@code bci-sync://pair?v=1&hosts=<ip,ip,127.0.0.1>&port=<port>&code=<code>}.
     * The phone tries every host (the USB one last) and keeps the first that answers.
     */
    public static String pairingUrl(List<String> lanAddresses, int port, String code) {
        List<String> hosts = new ArrayList<>(lanAddresses);
        hosts.add(USB_HOST);
        return PAIRING_SCHEME + "://pair?v=1"
                + "&hosts=" + encode(String.join(",", hosts))
                + "&port=" + port
                + "&code=" + encode(code);
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    @Bean
    public FilterRegistrationBean<MobileSyncFilter> mobileSyncFilter(MobileSyncGuard guard) {
        FilterRegistrationBean<MobileSyncFilter> registration = new FilterRegistrationBean<>(new MobileSyncFilter(guard));
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return registration;
    }

    @EventListener(ApplicationReadyEvent.class)
    public void announce(ApplicationReadyEvent event) {
        MobileSyncGuard guard = event.getApplicationContext().getBean(MobileSyncGuard.class);
        if (!guard.enabled()) return;
        boolean network = onNetwork(event.getApplicationContext().getEnvironment()
                .getProperty("app.mobile-sync.address", "0.0.0.0"));
        List<String> urls = lanAddresses().stream().map(a -> "http://" + a + ":" + guard.port()).toList();
        String phoneAddress = !network ? "(USB cable only)"
                : urls.isEmpty() ? "(no network address found)" : String.join("  or  ", urls);
        log.info("""

                ===============================================
                 Mobile sync is ON ({})
                   Phone address : {}
                   Over USB      : 127.0.0.1:{} (USB debugging on, adb on this computer)
                   Pairing code  : {}
                 Pairing QR code: open this app in the browser > Phone Sync
                 In the phone app: 书库 > 从电脑同步 > 扫码配对
                ===============================================""",
                network ? "this network and USB" : "USB only", phoneAddress, guard.port(), guard.displayToken());
    }

    /**
     * This machine's IPv4 addresses on its real network adapters, as the phone would reach it:
     * Wi-Fi first, without the adapters of virtual machines, containers and VPNs.
     */
    public static List<String> lanAddresses() {
        List<String[]> found = new ArrayList<>();
        try {
            for (NetworkInterface nic : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                String label = nic.getName() + " " + nic.getDisplayName();
                if (!nic.isUp() || nic.isLoopback() || nic.isVirtual() || VIRTUAL.matcher(label).find()) continue;
                for (InetAddress address : Collections.list(nic.getInetAddresses())) {
                    if (address instanceof Inet4Address && !address.isLinkLocalAddress()) {
                        found.add(new String[]{WIRELESS.matcher(label).find() ? "0" : "1", address.getHostAddress()});
                    }
                }
            }
        } catch (SocketException e) {
            log.warn("Could not list network addresses", e);
        }
        return found.stream().sorted(Comparator.comparing((String[] a) -> a[0])).map(a -> a[1]).distinct().toList();
    }
}
