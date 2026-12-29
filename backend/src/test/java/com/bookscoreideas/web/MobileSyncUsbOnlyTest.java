package com.bookscoreideas.web;

import com.bookscoreideas.BooksCoreIdeasApplication;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.server.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.file.Files;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeFalse;

/**
 * Mobile sync for the USB cable only (start-prod -UsbOnly, doc/mobile-app/plan.md §6.4): the sync
 * port stays on this machine, where {@code adb reverse} delivers the phone's requests, and still
 * needs the pairing code.
 */
class MobileSyncUsbOnlyTest {

    private static final String CODE = "ABCDE-FGHJK";
    private static ConfigurableApplicationContext app;
    private static int mainPort;
    private static int syncPort;

    @BeforeAll
    static void start() throws IOException {
        try (ServerSocket free = new ServerSocket(0)) {
            syncPort = free.getLocalPort();
        }
        app = new SpringApplicationBuilder(BooksCoreIdeasApplication.class)
                .profiles("prod")
                .run("--server.port=0",
                        "--spring.datasource.url=jdbc:h2:mem:bci-usb-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1",
                        "--app.upload.dir=" + Files.createTempDirectory("bci-usb-images"),
                        "--app.mobile-sync.port=" + syncPort,
                        "--app.mobile-sync.token=" + CODE,
                        "--app.mobile-sync.address=127.0.0.1",
                        "--app.mobile-sync.usb=false");
        mainPort = ((ServletWebServerApplicationContext) app).getWebServer().getPort();
    }

    @AfterAll
    static void stop() {
        if (app != null) app.close();
    }

    @Test
    void theSyncPortIsNotOnTheNetwork() throws IOException {
        List<InetAddress> addresses = MobileSyncTest.networkAddresses();
        assumeFalse(addresses.isEmpty(), "this machine has no network address to try");
        for (InetAddress address : addresses) {
            assertThatThrownBy(() -> MobileSyncTest.connect(address, syncPort).close())
                    .as("sync port via %s", address.getHostAddress())
                    .isInstanceOf(IOException.class);
        }
    }

    @Test
    void theSyncPortAnswersOnThisMachineWithThePairingCode() throws Exception {
        assertThat(MobileSyncTest.get(syncPort, "/api/mobile-sync/ping", null).statusCode()).isEqualTo(401);
        assertThat(MobileSyncTest.get(syncPort, "/api/mobile-sync/ping", CODE).statusCode()).isEqualTo(200);
        assertThat(MobileSyncTest.get(syncPort, "/api/books", CODE).statusCode()).isEqualTo(404);
    }

    @Test
    void theQrCodeOffersOnlyTheUsbAddress() throws Exception {
        String info = new String(MobileSyncTest.get(mainPort, "/api/mobile-sync/info", null).body());

        assertThat(info).contains("\"network\":false", "\"addresses\":[]",
                "\"pairingUrl\":\"bci-sync://pair?v=1&hosts=127.0.0.1&port=" + syncPort + "&code=" + CODE + "\"");
    }
}
