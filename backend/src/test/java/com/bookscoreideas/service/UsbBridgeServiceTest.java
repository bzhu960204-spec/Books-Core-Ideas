package com.bookscoreideas.service;

import com.bookscoreideas.service.UsbBridgeService.Output;
import com.bookscoreideas.service.UsbBridgeService.UsbDevice;
import com.bookscoreideas.service.UsbBridgeService.UsbStatus;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;

/** The USB bridge (doc/mobile-app/plan.md §6.4) against a scripted adb. */
class UsbBridgeServiceTest {

    private static final String ADB = "C:/sdk/platform-tools/adb.exe";

    private final List<String> calls = new ArrayList<>();

    private UsbBridgeService bridge(Function<String, Output> adb) {
        return new UsbBridgeService(true, 8090, () -> ADB, command -> {
            String args = String.join(" ", command.subList(1, command.size()));
            calls.add(args);
            return adb.apply(args);
        });
    }

    @Test
    void mapsTheSyncPortOfEveryReadyPhoneAndLeavesTheOthersAlone() {
        UsbBridgeService bridge = bridge(args -> switch (args) {
            case "devices -l" -> new Output(0, """
                    List of devices attached
                    R58M123ABC             device usb:1-1 product:a52 model:Galaxy_A52 device:a52q transport_id:3
                    9B261FFAZ001           unauthorized usb:1-2 transport_id:4

                    """);
            case "-s R58M123ABC reverse --list" -> new Output(0, "");
            case "-s R58M123ABC reverse tcp:8090 tcp:8090" -> new Output(0, "8090\n");
            default -> throw new AssertionError("unexpected adb " + args);
        });

        UsbStatus status = bridge.refresh();

        assertThat(status.adbPath()).isEqualTo(ADB);
        assertThat(status.devices()).containsExactly(
                new UsbDevice("R58M123ABC", "Galaxy A52", "device", true),
                new UsbDevice("9B261FFAZ001", null, "unauthorized", false));
    }

    @Test
    void anExistingMappingIsKept() {
        UsbBridgeService bridge = bridge(args -> switch (args) {
            case "devices -l" -> new Output(0, "List of devices attached\nemulator-5554 device model:Pixel_9\n");
            case "-s emulator-5554 reverse --list" -> new Output(0, "UsbFfs tcp:8090 tcp:8090\n");
            default -> throw new AssertionError("unexpected adb " + args);
        });

        assertThat(bridge.refresh().devices()).containsExactly(new UsbDevice("emulator-5554", "Pixel 9", "device", true));
    }

    @Test
    void aFailedMappingIsReportedAsNotConnected() {
        UsbBridgeService bridge = bridge(args -> switch (args) {
            case "devices -l" -> new Output(0, "List of devices attached\nABC device\n");
            case "-s ABC reverse --list" -> new Output(0, "");
            default -> new Output(1, "error: more than one device");
        });

        assertThat(bridge.refresh().devices()).containsExactly(new UsbDevice("ABC", null, "device", false));
    }

    @Test
    void withoutAdbThereIsNothingToDo() {
        UsbBridgeService bridge = new UsbBridgeService(true, 8090, () -> null, command -> {
            throw new AssertionError("adb was run");
        });

        assertThat(bridge.refresh()).isEqualTo(new UsbStatus(true, null, List.of(), null));
    }

    @Test
    void anAdbThatDoesNotAnswerIsReported() {
        assertThat(bridge(args -> null).refresh().error()).isEqualTo("adb did not answer");
    }

    @Test
    void stoppingRemovesTheMappingsItMade() {
        UsbBridgeService bridge = bridge(args -> switch (args) {
            case "devices -l" -> new Output(0, "List of devices attached\nABC device\n");
            case "-s ABC reverse --list" -> new Output(0, "");
            default -> new Output(0, "");
        });
        bridge.refresh();
        calls.clear();

        bridge.stop();

        assertThat(calls).containsExactly("-s ABC reverse --remove tcp:8090");
    }
}
