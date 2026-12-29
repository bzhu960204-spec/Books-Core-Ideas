package com.bookscoreideas.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Set;

/**
 * On the mobile sync port, lets through only the read-only sync endpoints, and only with the
 * pairing code in {@value #TOKEN_HEADER}. Requests on the main (loopback-only) port pass
 * untouched. Rejections carry no body.
 */
public class MobileSyncFilter extends OncePerRequestFilter {

    public static final String TOKEN_HEADER = "X-Sync-Token";
    static final Set<String> SYNC_PATHS = Set.of("/api/mobile-sync/ping", "/api/mobile-sync/books",
            "/api/mobile-sync/export");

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
        if (!"GET".equals(request.getMethod()) || !SYNC_PATHS.contains(request.getRequestURI())) {
            response.setStatus(HttpServletResponse.SC_NOT_FOUND);
            return;
        }
        switch (guard.check(request.getHeader(TOKEN_HEADER))) {
            case OK -> chain.doFilter(request, response);
            case WRONG -> response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            case LOCKED -> response.setStatus(429);
        }
    }
}
