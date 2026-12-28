package com.bookscoreideas.web;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;

/**
 * Mobile sync (doc/mobile-app/plan.md §6): when {@code app.mobile-sync.port} is set, a second
 * connector on that port answers the phone on the local network. Everything there needs the
 * pairing code, which is random per start unless {@code app.mobile-sync.token} fixes it.
 * After {@value #MAX_FAILURES} wrong codes in a row the port refuses every request for
 * {@link #LOCKOUT}, so the code cannot be guessed by trying.
 */
public class MobileSyncGuard {

    public enum Result { OK, WRONG, LOCKED }

    static final int MAX_FAILURES = 10;
    static final Duration LOCKOUT = Duration.ofMinutes(5);
    // No 0/O, 1/I/L: the code is read off the screen and typed on a phone.
    private static final String ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final int CODE_LENGTH = 10;

    private final int port;
    private final String token;
    private final Clock clock;
    private int failures;
    private Instant lockedUntil = Instant.MIN;

    public MobileSyncGuard(int port, String configuredToken, Clock clock) {
        this.port = port;
        this.token = configuredToken == null || configuredToken.isBlank() ? newToken() : normalize(configuredToken);
        this.clock = clock;
    }

    public boolean enabled() {
        return port > 0;
    }

    public int port() {
        return port;
    }

    /** The code as shown to the user, in two groups of five. */
    public String displayToken() {
        return token.length() == CODE_LENGTH ? token.substring(0, 5) + "-" + token.substring(5) : token;
    }

    public synchronized Result check(String presented) {
        Instant now = clock.instant();
        if (now.isBefore(lockedUntil)) return Result.LOCKED;
        byte[] expected = token.getBytes(StandardCharsets.UTF_8);
        byte[] actual = normalize(presented).getBytes(StandardCharsets.UTF_8);
        if (MessageDigest.isEqual(expected, actual)) {
            failures = 0;
            return Result.OK;
        }
        if (++failures >= MAX_FAILURES) {
            failures = 0;
            lockedUntil = now.plus(LOCKOUT);
        }
        return Result.WRONG;
    }

    /** Codes are compared case-insensitively, ignoring the dash and spaces. */
    static String normalize(String code) {
        return code == null ? "" : code.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
    }

    private static String newToken() {
        SecureRandom random = new SecureRandom();
        StringBuilder code = new StringBuilder(CODE_LENGTH);
        for (int i = 0; i < CODE_LENGTH; i++) code.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
        return code.toString();
    }
}
