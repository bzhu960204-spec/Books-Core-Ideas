package com.bookscoreideas.service;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Mobile sync over a USB cable (doc/mobile-app/plan.md §6.4), for computers whose firewall keeps
 * the phone out of the Wi-Fi (e.g. a company laptop on a "public" network). Every few seconds it
 * asks adb for phones connected with USB debugging and maps each one's {@code 127.0.0.1:<sync port>}
 * to this computer's sync port ({@code adb reverse}). Only the sync port is mapped, never the main
 * one: the phone then reaches exactly what it reaches over Wi-Fi, with the pairing code.
 */
public class UsbBridgeService {

    private static final Logger log = LoggerFactory.getLogger(UsbBridgeService.class);
    private static final long PERIOD_SECONDS = 5;
    private static final long COMMAND_TIMEOUT_SECONDS = 8;
    private static final Pattern DEVICE_LINE =
            Pattern.compile("^(\\S+)\\s+(device|unauthorized|offline|recovery|sideload|bootloader|no permissions)\\b(.*)$");
    private static final Pattern MODEL = Pattern.compile("\\bmodel:(\\S+)");

    /**
     * @param state     adb's state: "device" (ready), "unauthorized" (allow USB debugging on the phone), "offline", ...
     * @param forwarded whether the phone's 127.0.0.1:port reaches this computer's sync port
     */
    public record UsbDevice(String serial, String model, String state, boolean forwarded) {}

    /** @param adbPath null when adb was not found */
    public record UsbStatus(boolean enabled, String adbPath, List<UsbDevice> devices, String error) {}

    record Output(int exitCode, String text) {}

    /** Runs a command; null when it could not start or did not finish in time. */
    interface CommandRunner {
        Output run(List<String> command);
    }

    private final boolean enabled;
    private final int port;
    private final Supplier<String> adbFinder;
    private final CommandRunner runner;
    private final Set<String> forwardedSerials = ConcurrentHashMap.newKeySet();
    private ScheduledExecutorService scheduler;
    private volatile UsbStatus status;
    private volatile String lastAdb;

    public UsbBridgeService(boolean enabled, int port, String configuredAdb) {
        this(enabled, port, () -> findAdb(configuredAdb), UsbBridgeService::execute);
    }

    UsbBridgeService(boolean enabled, int port, Supplier<String> adbFinder, CommandRunner runner) {
        this.enabled = enabled;
        this.port = port;
        this.adbFinder = adbFinder;
        this.runner = runner;
        this.status = new UsbStatus(enabled, null, List.of(), null);
    }

    @PostConstruct
    void start() {
        if (!enabled) return;
        scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "usb-bridge");
            t.setDaemon(true);
            return t;
        });
        scheduler.scheduleWithFixedDelay(this::refreshQuietly, 1, PERIOD_SECONDS, TimeUnit.SECONDS);
    }

    /** Takes back the mappings this app made, so the phone's 127.0.0.1:port is free again. */
    @PreDestroy
    void stop() {
        if (scheduler != null) scheduler.shutdownNow();
        String adb = lastAdb;
        if (adb == null) return;
        for (String serial : forwardedSerials) {
            runner.run(List.of(adb, "-s", serial, "reverse", "--remove", mapping()));
        }
        forwardedSerials.clear();
    }

    public UsbStatus status() {
        return status;
    }

    private void refreshQuietly() {
        try {
            status = refresh();
        } catch (RuntimeException e) {
            log.debug("USB bridge check failed", e);
            status = new UsbStatus(true, status.adbPath(), List.of(), e.getMessage());
        }
    }

    /** One round: list the phones and make sure each ready one has its reverse mapping. */
    UsbStatus refresh() {
        String adb = adbFinder.get();
        lastAdb = adb;
        if (adb == null) return new UsbStatus(true, null, List.of(), null);
        Output devices = runner.run(List.of(adb, "devices", "-l"));
        if (devices == null) return new UsbStatus(true, adb, List.of(), "adb did not answer");
        String mapping = mapping();
        List<UsbDevice> found = new ArrayList<>();
        for (String line : devices.text().split("\\R")) {
            Matcher m = DEVICE_LINE.matcher(line.trim());
            if (!m.matches()) continue;
            String serial = m.group(1);
            String state = m.group(2);
            Matcher model = MODEL.matcher(m.group(3));
            boolean forwarded = false;
            if ("device".equals(state)) {
                Output list = runner.run(List.of(adb, "-s", serial, "reverse", "--list"));
                forwarded = list != null && list.text().contains(mapping + " " + mapping);
                if (!forwarded) {
                    Output added = runner.run(List.of(adb, "-s", serial, "reverse", mapping, mapping));
                    forwarded = added != null && added.exitCode() == 0;
                    if (forwarded) log.info("Mobile sync over USB: phone {} reaches the sync port through 127.0.0.1:{}", serial, port);
                }
                if (forwarded) forwardedSerials.add(serial);
            }
            found.add(new UsbDevice(serial, model.find() ? model.group(1).replace('_', ' ') : null, state, forwarded));
        }
        return new UsbStatus(true, adb, found, null);
    }

    private String mapping() {
        return "tcp:" + port;
    }

    /** adb from app.mobile-sync.adb-path, the Android SDK (ANDROID_HOME, the usual install folders) or the PATH. */
    static String findAdb(String configured) {
        String exe = System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win") ? "adb.exe" : "adb";
        List<Path> candidates = new ArrayList<>();
        if (configured != null && !configured.isBlank()) candidates.add(Path.of(configured.trim()));
        for (String env : List.of("ANDROID_HOME", "ANDROID_SDK_ROOT")) {
            String sdk = System.getenv(env);
            if (sdk != null && !sdk.isBlank()) candidates.add(Path.of(sdk, "platform-tools", exe));
        }
        String localAppData = System.getenv("LOCALAPPDATA");
        if (localAppData != null) candidates.add(Path.of(localAppData, "Android", "Sdk", "platform-tools", exe));
        String home = System.getProperty("user.home");
        candidates.add(Path.of(home, "Android", "Sdk", "platform-tools", exe));
        candidates.add(Path.of(home, "Library", "Android", "sdk", "platform-tools", exe));
        String path = System.getenv("PATH");
        if (path != null) {
            for (String dir : path.split(File.pathSeparator)) {
                if (dir.isBlank()) continue;
                try {
                    candidates.add(Path.of(dir.trim(), exe));
                } catch (RuntimeException ignored) {
                    // A malformed PATH entry
                }
            }
        }
        return candidates.stream().filter(Files::isRegularFile).findFirst().map(Path::toString).orElse(null);
    }

    private static Output execute(List<String> command) {
        Process process = null;
        try {
            process = new ProcessBuilder(command).redirectErrorStream(true).start();
            InputStream out = process.getInputStream();
            if (!process.waitFor(COMMAND_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                return null;
            }
            return new Output(process.exitValue(), new String(out.readAllBytes(), StandardCharsets.UTF_8));
        } catch (IOException e) {
            return null;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            if (process != null) process.destroyForcibly();
            return null;
        }
    }
}
