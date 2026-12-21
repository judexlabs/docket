import { describe, expect, it } from 'vite-plus/test';
import { isPrivateOrReservedIp, sha256Hex, validateExhibitUrl } from './url-guard.ts';

describe('url guard and SSRF protection', () => {
  it('accepts valid public https URLs and produces a matching sha256 hex urlHash', async () => {
    const result = validateExhibitUrl('https://github.com/org/repo/issues/1');

    expect(result.ok).toBe(true);

    if (!result.ok) {
      throw new Error('Expected valid URL');
    }

    expect(result.normalizedUrl).toBe('https://github.com/org/repo/issues/1');
    expect(result.urlHash).toMatch(/^[0-9a-f]{64}$/);

    expect(result.urlHash).toBe(await sha256Hex(result.normalizedUrl));
  });

  it('rejects non-https and private or reserved destinations', () => {
    const blocked = [
      'http://github.com/org/repo/issues/1',
      'https://localhost',
      'https://app.localhost/path',
      'https://printer.local/status',
      'https://0.0.0.0',
      'https://127.0.0.1',
      'https://10.0.0.1',
      'https://172.16.0.5',
      'https://192.168.1.1',
      'https://100.64.0.1',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]',
      'https://[::ffff:127.0.0.1]',
      'https://[fc00::1]',
      'https://[fe80::1]',
    ];

    for (const url of blocked) {
      expect(validateExhibitUrl(url).ok, url).toBe(false);
    }
  });

  it('classifies private IP literals, IPv4-mapped IPv6, and local hostnames directly', () => {
    const blockedHosts = [
      '[::ffff:127.0.0.1]',
      '[::ffff:7f00:1]',
      '[::127.0.0.1]',
      '[::ffff:0:127.0.0.1]',
      '[64:ff9b::127.0.0.1]',
      '[64:ff9b:1::1]',
      '[2002:7f00:1::]',
      '[ff02::1]',
      '0.1.2.3',
      '0177.0.0.1',
      '127.1',
      '2130706433',
      '0x7f000001',
      '198.18.0.1',
      '224.0.0.1',
      '240.0.0.1',
      'sub.localhost.',
      'service.local',
      'metadata.google.internal',
      'router.home.arpa',
    ];

    for (const host of blockedHosts) {
      expect(isPrivateOrReservedIp(host), host).toBe(true);
    }

    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);
    expect(isPrivateOrReservedIp('github.com')).toBe(false);
  });
});
