package com.bookscoreideas.config;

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
import java.time.Clock;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Mobile sync (doc/mobile-app/plan.md §6), off unless {@code app.mobile-sync.port} is set
 * (start-prod.ps1 -MobileSync). Then a second connector listens on that port on every
 * network adapter, while the main connector stays on {@code server.address} (127.0.0.1,
 * SEC-03). {@link MobileSyncFilter} limits the second port to the sync endpoints (reads, plus
 * the phone's edits to saved passages) and the pairing code.
 */
@Configuration
public class MobileSyncConfig {

    private static final Logger log = LoggerFactory.getLogger(MobileSyncConfig.class);

    @Bean
    public MobileSyncGuard mobileSyncGuard(@Value("${app.mobile-sync.port:0}") int port,
                                           @Value("${app.mobile-sync.token:}") String token) {
        return new MobileSyncGuard(port, token, Clock.systemUTC());
    }

    @Bean
    public WebServerFactoryCustomizer<TomcatServletWebServerFactory> mobileSyncConnector(MobileSyncGuard guard) {
        return factory -> {
            if (!guard.enabled()) return;
            Connector connector = new Connector();
            connector.setPort(guard.port());
            connector.setProperty("address", "0.0.0.0");
            factory.addAdditionalConnectors(connector);
        };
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
        List<String> urls = lanAddresses().stream().map(a -> "http://" + a + ":" + guard.port()).toList();
        log.info("""

                ===============================================
                 Mobile sync is ON (this network only)
                   Phone address : {}
                   Pairing code  : {}
                 In the phone app: 书库 > 从电脑同步
                ===============================================""",
                urls.isEmpty() ? "(no network address found)" : String.join("  or  ", urls),
                guard.displayToken());
    }

    /** This machine's IPv4 addresses on its network adapters, as the phone would reach it. */
    public static List<String> lanAddresses() {
        List<String> result = new ArrayList<>();
        try {
            for (NetworkInterface nic : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!nic.isUp() || nic.isLoopback() || nic.isVirtual()) continue;
                for (InetAddress address : Collections.list(nic.getInetAddresses())) {
                    if (address instanceof Inet4Address && !address.isLinkLocalAddress()) {
                        result.add(address.getHostAddress());
                    }
                }
            }
        } catch (SocketException e) {
            log.warn("Could not list network addresses", e);
        }
        return result;
    }
}
