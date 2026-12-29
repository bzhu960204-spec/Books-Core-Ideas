package com.bookscoreideas.web;

import com.bookscoreideas.BooksCoreIdeasApplication;
import com.bookscoreideas.entity.Book;
import com.bookscoreideas.entity.BookCollection;
import com.bookscoreideas.entity.BookCollectionItem;
import com.bookscoreideas.repository.BookCollectionItemRepository;
import com.bookscoreideas.repository.BookCollectionRepository;
import com.bookscoreideas.repository.BookRepository;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.server.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assumptions.assumeFalse;

/**
 * Mobile sync (doc/mobile-app/plan.md §6) on real sockets, started the way start-prod -MobileSync
 * starts it: the main port must stay loopback-only (SEC-03) while the sync port answers on the
 * network, and only with the pairing code, and only for the read-only sync endpoints.
 */
class MobileSyncTest {

    private static final String CODE = "ABCDE-FGHJK";
    private static ConfigurableApplicationContext app;
    private static int mainPort;
    private static int syncPort;
    private static long bookA;
    private static long bookB;
    private static final HttpClient http = HttpClient.newHttpClient();

    @BeforeAll
    static void start() throws IOException {
        try (ServerSocket free = new ServerSocket(0)) {
            syncPort = free.getLocalPort();
        }
        String images = Files.createTempDirectory("bci-sync-images").toString();
        app = new SpringApplicationBuilder(BooksCoreIdeasApplication.class)
                .profiles("prod")
                .run("--server.port=0",
                        "--spring.datasource.url=jdbc:h2:mem:bci-sync-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1",
                        "--app.upload.dir=" + images,
                        "--app.mobile-sync.port=" + syncPort,
                        "--app.mobile-sync.token=" + CODE,
                        "--app.mobile-sync.usb=false");
        mainPort = ((ServletWebServerApplicationContext) app).getWebServer().getPort();

        BookRepository books = app.getBean(BookRepository.class);
        bookA = books.save(book("Sync Alpha")).getId();
        bookB = books.save(book("Sync Beta")).getId();
        BookCollection shelf = new BookCollection();
        shelf.setName("Shelf");
        shelf = app.getBean(BookCollectionRepository.class).save(shelf);
        BookCollection sub = new BookCollection();
        sub.setName("Sub");
        sub.setParentId(shelf.getId());
        sub = app.getBean(BookCollectionRepository.class).save(sub);
        BookCollectionItem item = new BookCollectionItem();
        item.setCollectionId(sub.getId());
        item.setBookId(bookA);
        app.getBean(BookCollectionItemRepository.class).save(item);
    }

    private static Book book(String title) {
        Book book = new Book();
        book.setTitle(title);
        book.setAuthor("Tester");
        return book;
    }

    @AfterAll
    static void stop() {
        if (app != null) app.close();
    }

    @Test
    void theMainPortStaysOnThisMachineWhileTheSyncPortIsOnTheNetwork() throws IOException {
        List<InetAddress> addresses = networkAddresses();
        assumeFalse(addresses.isEmpty(), "this machine has no network address to try");
        for (InetAddress address : addresses) {
            assertThatThrownBy(() -> connect(address, mainPort).close())
                    .as("main port via %s", address.getHostAddress())
                    .isInstanceOf(IOException.class);
            try (Socket socket = connect(address, syncPort)) {
                assertThat(socket.isConnected()).as("sync port via %s", address.getHostAddress()).isTrue();
            }
        }
    }

    @Test
    void theSyncPortNeedsThePairingCode() throws Exception {
        assertThat(get(syncPort, "/api/mobile-sync/ping", null).statusCode()).isEqualTo(401);
        assertThat(get(syncPort, "/api/mobile-sync/export", "WRONG-CODE1").statusCode()).isEqualTo(401);

        HttpResponse<byte[]> ping = get(syncPort, "/api/mobile-sync/ping", "abcde fghjk");
        assertThat(ping.statusCode()).isEqualTo(200);
        assertThat(new String(ping.body())).contains("\"formatVersion\":2");
    }

    @Test
    void theSyncPortServesTheMigrationZip() throws Exception {
        HttpResponse<byte[]> export = get(syncPort, "/api/mobile-sync/export", CODE);

        assertThat(export.statusCode()).isEqualTo(200);
        assertThat(export.headers().firstValue("Content-Type")).hasValue("application/zip");
        assertThat(new String(export.body(), 0, 2)).isEqualTo("PK");
        assertThat(manifest(export.body())).contains("Sync Alpha", "Sync Beta");
    }

    @Test
    void theSyncPortListsTheBooksWithTheirCollections() throws Exception {
        assertThat(get(syncPort, "/api/mobile-sync/books", null).statusCode()).isEqualTo(401);

        HttpResponse<byte[]> list = get(syncPort, "/api/mobile-sync/books", CODE);

        assertThat(list.statusCode()).isEqualTo(200);
        assertThat(new String(list.body(), StandardCharsets.UTF_8)).contains(
                "{\"id\":" + bookA + ",\"title\":\"Sync Alpha\",\"author\":\"Tester\",\"collectionPaths\":[[\"Shelf\",\"Sub\"]]}",
                "{\"id\":" + bookB + ",\"title\":\"Sync Beta\",\"author\":\"Tester\",\"collectionPaths\":[]}");
    }

    @Test
    void theSyncPortExportsOnlyTheChosenBooks() throws Exception {
        HttpResponse<byte[]> export = get(syncPort, "/api/mobile-sync/export?ids=" + bookA + ",999999", CODE);

        assertThat(export.statusCode()).isEqualTo(200);
        assertThat(manifest(export.body())).contains("Sync Alpha").doesNotContain("Sync Beta");
    }

    @Test
    void anEmptyOrUnknownChoiceIsRejectedRatherThanExportingEverything() throws Exception {
        for (String query : List.of("?ids=", "?ids=999999", "?ids=abc")) {
            assertThat(get(syncPort, "/api/mobile-sync/export" + query, CODE).statusCode()).as(query).isEqualTo(400);
        }
    }

    private static String manifest(byte[] zip) throws IOException {
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry entry; (entry = in.getNextEntry()) != null; ) {
                if (entry.getName().equals("manifest.json")) return new String(in.readAllBytes(), StandardCharsets.UTF_8);
            }
        }
        throw new AssertionError("no manifest.json");
    }

    @Test
    void theSyncPortServesNothingElseEvenWithTheCode() throws Exception {
        for (String path : List.of("/api/books", "/api/mobile-sync/info", "/", "/actuator/health", "/api/migration/export")) {
            assertThat(get(syncPort, path, CODE).statusCode()).as(path).isEqualTo(404);
        }
        HttpRequest post = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + syncPort + "/api/mobile-sync/export"))
                .header(MobileSyncFilter.TOKEN_HEADER, CODE)
                .POST(HttpRequest.BodyPublishers.noBody()).build();
        assertThat(http.send(post, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(404);
    }

    @Test
    void theSyncPortTakesThePhonesMarkEditsWithThePairingCode() throws Exception {
        String uid = UUID.randomUUID().toString();
        String body = "{\"edits\":[{\"uid\":\"" + uid + "\",\"op\":\"delete\",\"book\":{\"title\":\"Sync Alpha\"}}]}";

        assertThat(postMarks(body, null, "application/json").statusCode()).isEqualTo(401);
        assertThat(postMarks(body, CODE, "text/plain").statusCode()).isEqualTo(415);
        assertThat(postMarks(body, CODE, null).statusCode()).isEqualTo(415);
        HttpResponse<String> ok = postMarks(body, CODE, "application/json; charset=UTF-8");
        assertThat(ok.statusCode()).isEqualTo(200);
        assertThat(ok.body()).isEqualTo("{\"results\":[{\"uid\":\"" + uid + "\",\"status\":\"applied\"}]}");

        HttpRequest get = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + syncPort + "/api/mobile-sync/marks"))
                .header(MobileSyncFilter.TOKEN_HEADER, CODE).GET().build();
        assertThat(http.send(get, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(404);
    }

    @Test
    void aMarkEditsBodyOverOneMegabyteIsRefusedUnread() throws Exception {
        String big = "{\"edits\":[],\"pad\":\"" + "x".repeat(MobileSyncFilter.MAX_MARKS_BODY) + "\"}";
        assertThat(postMarks(big, CODE, "application/json").statusCode()).isEqualTo(413);

        // Without a declared length (chunked), the filter stops reading after the limit.
        byte[] bytes = big.getBytes(StandardCharsets.UTF_8);
        HttpRequest chunked = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + syncPort + "/api/mobile-sync/marks"))
                .header(MobileSyncFilter.TOKEN_HEADER, CODE)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(bytes))).build();
        assertThat(http.send(chunked, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(413);

        String justUnder = "{\"edits\":[],\"pad\":\"" + "x".repeat(MobileSyncFilter.MAX_MARKS_BODY - 30) + "\"}";
        assertThat(postMarks(justUnder, CODE, "application/json").statusCode()).isEqualTo(200);
    }

    private static HttpResponse<String> postMarks(String body, String code, String contentType) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:" + syncPort + "/api/mobile-sync/marks"))
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
        if (code != null) request.header(MobileSyncFilter.TOKEN_HEADER, code);
        if (contentType != null) request.header("Content-Type", contentType);
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    }

    @Test
    void theMainPortShowsWhatToEnterOnThePhone() throws Exception {
        HttpResponse<byte[]> info = get(mainPort, "/api/mobile-sync/info", null);

        assertThat(info.statusCode()).isEqualTo(200);
        String body = new String(info.body());
        assertThat(body).contains("\"pairingCode\":\"" + CODE + "\"", "\"port\":" + syncPort, "\"network\":true",
                "\"usb\":{\"enabled\":false");
        // The QR code: every address the phone may try, the USB one last, with the port and the code.
        assertThat(body).containsPattern("\"pairingUrl\":\"bci-sync://pair\\?v=1&hosts=[0-9.%C]*127\\.0\\.0\\.1&port="
                + syncPort + "&code=" + CODE + "\"");
        assertThat(get(mainPort, "/api/books", null).statusCode()).isEqualTo(200);
    }

    static HttpResponse<byte[]> get(int port, String path, String code) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
        if (code != null) request.header(MobileSyncFilter.TOKEN_HEADER, code);
        return http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
    }

    static Socket connect(InetAddress address, int port) throws IOException {
        Socket socket = new Socket();
        try {
            socket.connect(new InetSocketAddress(address, port), 5000);
            return socket;
        } catch (IOException e) {
            socket.close();
            throw e;
        }
    }

    static List<InetAddress> networkAddresses() throws IOException {
        List<InetAddress> result = new ArrayList<>();
        for (NetworkInterface nic : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!nic.isUp() || nic.isLoopback()) continue;
            for (InetAddress address : Collections.list(nic.getInetAddresses())) {
                if (address instanceof Inet4Address && !address.isLinkLocalAddress()) result.add(address);
            }
        }
        return result;
    }
}
