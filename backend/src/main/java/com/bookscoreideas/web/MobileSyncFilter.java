package com.bookscoreideas.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.InvalidMediaTypeException;
import org.springframework.http.MediaType;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/**
 * On the mobile sync port, lets through only the sync endpoints, and only with the pairing
 * code in {@value #TOKEN_HEADER}: GET ping, books and export, and POST marks
 * (two-way-marks-sync.md §5.2), whose body must be JSON of at most {@value #MAX_MARKS_BODY}
 * bytes (413 otherwise, without reading the rest). Requests on the main (loopback-only) port
 * pass untouched. Rejections carry no body.
 */
public class MobileSyncFilter extends OncePerRequestFilter {

    public static final String TOKEN_HEADER = "X-Sync-Token";
    public static final int MAX_MARKS_BODY = 1024 * 1024;
    static final String MARKS_PATH = "/api/mobile-sync/marks";
    static final Set<String> SYNC_PATHS = Set.of("GET /api/mobile-sync/ping", "GET /api/mobile-sync/books",
            "GET /api/mobile-sync/export", "POST " + MARKS_PATH);

    private final MobileSyncGuard guard;

    public MobileSyncFilter(MobileSyncGuard guard) {
        this.guard = guard;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        if (!guard.enabled() || request.getLocalPort() != guard.port()) {
            chain.doFilter(request, response);
            return;
        }
        if (!SYNC_PATHS.contains(request.getMethod() + " " + request.getRequestURI())) {
            response.setStatus(HttpServletResponse.SC_NOT_FOUND);
            return;
        }
        switch (guard.check(request.getHeader(TOKEN_HEADER))) {
            case OK -> {
                if (!"POST".equals(request.getMethod())) {
                    chain.doFilter(request, response);
                    return;
                }
                if (!isJson(request.getContentType())) {
                    response.setStatus(HttpServletResponse.SC_UNSUPPORTED_MEDIA_TYPE);
                    return;
                }
                byte[] body = readLimited(request);
                if (body == null) {
                    // Tomcat discards the unread rest (up to maxSwallowSize) without buffering it.
                    response.setStatus(HttpServletResponse.SC_REQUEST_ENTITY_TOO_LARGE);
                    return;
                }
                chain.doFilter(new BufferedBody(request, body), response);
            }
            case WRONG -> response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            case LOCKED -> response.setStatus(429);
        }
    }

    private static boolean isJson(String contentType) {
        if (contentType == null) return false;
        try {
            return MediaType.APPLICATION_JSON.equalsTypeAndSubtype(MediaType.parseMediaType(contentType));
        } catch (InvalidMediaTypeException e) {
            return false;
        }
    }

    /** The whole body, or null if it is (or declares to be) larger than {@link #MAX_MARKS_BODY}. */
    private static byte[] readLimited(HttpServletRequest request) throws IOException {
        if (request.getContentLengthLong() > MAX_MARKS_BODY) return null;
        byte[] body = request.getInputStream().readNBytes(MAX_MARKS_BODY + 1);
        return body.length > MAX_MARKS_BODY ? null : body;
    }

    /** The request with its body already read into memory. */
    private static final class BufferedBody extends HttpServletRequestWrapper {
        private final byte[] body;

        BufferedBody(HttpServletRequest request, byte[] body) {
            super(request);
            this.body = body;
        }

        @Override
        public ServletInputStream getInputStream() {
            ByteArrayInputStream in = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override public int read() { return in.read(); }
                @Override public int read(byte[] b, int off, int len) { return in.read(b, off, len); }
                @Override public boolean isFinished() { return in.available() == 0; }
                @Override public boolean isReady() { return true; }
                @Override public void setReadListener(ReadListener listener) {
                    throw new UnsupportedOperationException();
                }
            };
        }

        @Override
        public BufferedReader getReader() {
            String encoding = getCharacterEncoding();
            Charset charset = encoding != null ? Charset.forName(encoding) : StandardCharsets.UTF_8;
            return new BufferedReader(new InputStreamReader(getInputStream(), charset));
        }

        @Override
        public int getContentLength() { return body.length; }

        @Override
        public long getContentLengthLong() { return body.length; }
    }
}
