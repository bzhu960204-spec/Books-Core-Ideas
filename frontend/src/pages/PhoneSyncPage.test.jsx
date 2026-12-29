import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import PhoneSyncPage from './PhoneSyncPage';
import { createQueryClient } from '../queries';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderWith(info) {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    expect(String(url)).toBe('/api/mobile-sync/info');
    return new Response(JSON.stringify(info), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  render(<QueryClientProvider client={createQueryClient()}><PhoneSyncPage /></QueryClientProvider>);
}

const usb = (devices, adbPath = 'C:/sdk/adb.exe') => ({ enabled: true, adbPath, devices, error: null });

describe('PhoneSyncPage', () => {
  it('shows the pairing QR code, the code, the addresses and the phones on the USB cable', async () => {
    renderWith({
      enabled: true, port: 8090, pairingCode: 'ABCDE-FGHJK', addresses: ['192.168.1.5'], network: true,
      pairingUrl: 'bci-sync://pair?v=1&hosts=192.168.1.5%2C127.0.0.1&port=8090&code=ABCDE-FGHJK',
      usb: usb([
        { serial: 'R58', model: 'Galaxy A52', state: 'device', forwarded: true },
        { serial: '9B2', model: null, state: 'unauthorized', forwarded: false },
      ]),
    });

    expect((await screen.findByTestId('pairing-code')).textContent).toBe('ABCDE-FGHJK');
    expect((await screen.findByAltText('Pairing QR code')).getAttribute('src')).toMatch(/^data:image\/png/);
    expect(screen.getByText('192.168.1.5:8090')).toBeTruthy();
    expect(screen.getByText('127.0.0.1:8090')).toBeTruthy();
    expect(screen.getByText('Galaxy A52')).toBeTruthy();
    expect(screen.getByText(/✓ Connected/)).toBeTruthy();
    expect(screen.getByText(/Allow USB debugging/)).toBeTruthy();
  });

  it('says when adb is missing and when the sync port is for the USB cable only', async () => {
    renderWith({
      enabled: true, port: 8090, pairingCode: 'ABCDE-FGHJK', addresses: [], network: false,
      pairingUrl: 'bci-sync://pair?v=1&hosts=127.0.0.1&port=8090&code=ABCDE-FGHJK', usb: usb([], null),
    });

    expect(await screen.findByText(/USB cable only/)).toBeTruthy();
    expect(screen.getByText(/adb was not found/)).toBeTruthy();
  });

  it('explains how to turn mobile sync on', async () => {
    renderWith({ enabled: false, port: 0, pairingCode: null, addresses: [], network: false, pairingUrl: null,
      usb: { enabled: false, adbPath: null, devices: [], error: null } });

    expect(await screen.findByText('Mobile sync is off')).toBeTruthy();
    expect(screen.getByText('start-prod.cmd -MobileSync')).toBeTruthy();
    expect(screen.queryByAltText('Pairing QR code')).toBeNull();
  });
});
