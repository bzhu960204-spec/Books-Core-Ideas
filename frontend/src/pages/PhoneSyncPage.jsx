import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useMobileSyncInfo } from '../queries';
import LoadError from '../components/feedback/LoadError';

const USB_STATES = {
  unauthorized: 'Allow USB debugging on the phone (tap “Allow” in the prompt)',
  offline: 'Connection lost: unplug and plug the cable in again',
  'no permissions': 'adb has no permission to use this phone',
};

// The pairing link as a QR code; dark on white whatever the theme, so every scanner reads it.
function PairingQr({ url }) {
  const [qr, setQr] = useState(null);
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(url, { margin: 2, width: 220, color: { dark: '#000000', light: '#ffffff' } })
      .then((data) => { if (current) setQr(data); })
      .catch(() => { if (current) setQr(null); });
    return () => { current = false; };
  }, [url]);
  return qr
    ? <img className="phone-sync-qr" src={qr} alt="Pairing QR code" width={220} height={220} />
    : <div className="phone-sync-qr" aria-hidden="true" />;
}

function UsbSection({ usb, port }) {
  const devices = usb?.devices ?? [];
  return (
    <section className="phone-sync-card" aria-label="USB cable">
      <h2 className="phone-sync-heading">USB cable</h2>
      <p className="phone-sync-muted">
        For a computer whose firewall keeps the phone out of the Wi-Fi (e.g. a company laptop). Android only.
      </p>
      {!usb?.enabled && <p className="phone-sync-muted">Turned off (app.mobile-sync.usb=false).</p>}
      {usb?.enabled && !usb.adbPath && (
        <p className="phone-sync-warning">
          adb was not found. Install the Android SDK Platform-Tools (or Android Studio), or start with
          {' '}<code>--app.mobile-sync.adb-path=&lt;path to adb.exe&gt;</code>, then restart the app.
        </p>
      )}
      {usb?.error && <p className="phone-sync-warning">{usb.error}</p>}
      {usb?.adbPath && (devices.length === 0 ? (
        <p className="phone-sync-muted">No phone with USB debugging is connected.</p>
      ) : (
        <ul className="phone-sync-devices">
          {devices.map((d) => (
            <li key={d.serial}>
              <span>{d.model ?? d.serial}</span>
              {d.forwarded
                ? <span className="phone-sync-ok">✓ Connected: scan the QR code, or use 127.0.0.1:{port}</span>
                : <span className="phone-sync-warning">{USB_STATES[d.state] ?? `State: ${d.state}`}</span>}
            </li>
          ))}
        </ul>
      ))}
      <ol className="phone-sync-steps">
        <li>On the phone: Settings › About phone, tap “Build number” 7 times to turn on Developer options.</li>
        <li>In Developer options turn on “USB debugging”, connect the cable and tap “Allow” on the phone.</li>
        <li>Once it shows “Connected” here, scan the QR code in the phone app. The phone uses the cable whenever it is plugged in.</li>
      </ol>
    </section>
  );
}

/**
 * What the phone app needs to sync (doc/mobile-app/plan.md §6): the pairing QR code (addresses,
 * port and code) and the USB cable's state. Mobile sync itself is started with start-prod -MobileSync.
 */
export default function PhoneSyncPage() {
  const { data: info, error, isPending, refetch } = useMobileSyncInfo();

  return (
    <div className="phone-sync-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Phone Sync</h1>
          <div className="page-ornament" />
        </div>
      </div>

      {isPending && <div className="loading">Loading</div>}
      {error && !info && <LoadError what="the mobile sync settings" error={error} onRetry={refetch} />}

      {info && !info.enabled && (
        <section className="phone-sync-card">
          <h2 className="phone-sync-heading">Mobile sync is off</h2>
          <p>Start the app with mobile sync to copy books to the Android reader app:</p>
          <ul className="phone-sync-steps">
            <li><code>start-prod.cmd -MobileSync</code>: over the Wi-Fi and the USB cable;</li>
            <li><code>start-prod.cmd -UsbOnly</code>: over the USB cable only (nothing is opened on the network).</li>
          </ul>
          <p className="phone-sync-muted">Then come back to this page for the pairing QR code.</p>
        </section>
      )}

      {info?.enabled && (
        <>
          <section className="phone-sync-card phone-sync-pairing" aria-label="Pair the phone">
            <PairingQr url={info.pairingUrl} />
            <div>
              <h2 className="phone-sync-heading">Pair the phone</h2>
              <p>In the phone app open 书库 › 从电脑同步 › <strong>扫码配对</strong> and scan this code.</p>
              <p className="phone-sync-muted">Can’t scan? Enter an address and the pairing code by hand:</p>
              <dl className="phone-sync-facts">
                <dt>Pairing code</dt>
                <dd className="phone-sync-code" data-testid="pairing-code">{info.pairingCode}</dd>
                <dt>{info.network ? 'Wi-Fi address' : 'Network'}</dt>
                <dd>
                  {!info.network && 'USB cable only (started with -UsbOnly)'}
                  {info.network && (info.addresses.length > 0
                    ? info.addresses.map((a) => `${a}:${info.port}`).join('  ·  ')
                    : <span className="phone-sync-warning">No network address found: is this computer on Wi-Fi or a cable?</span>)}
                </dd>
                <dt>USB address</dt>
                <dd>127.0.0.1:{info.port}</dd>
              </dl>
              <p className="phone-sync-muted">
                The code changes each time the app starts. Phone and computer need the same Wi-Fi; allow Java
                through Windows Firewall if asked.
              </p>
            </div>
          </section>
          <UsbSection usb={info.usb} port={info.port} />
        </>
      )}
    </div>
  );
}
