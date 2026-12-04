import { describe, it, expect } from 'vitest';
import { formatBytes } from './formatBytes';

describe('formatBytes', () => {
  it('shows small sizes in bytes', () => expect(formatBytes(512)).toBe('512 B'));
  it('shows kilobytes without decimals', () => expect(formatBytes(2048)).toBe('2 KB'));
  it('shows megabytes with one decimal', () => expect(formatBytes(5.5 * 1024 * 1024)).toBe('5.5 MB'));
  it('shows gigabytes with one decimal', () => expect(formatBytes(1.5 * 1024 ** 3)).toBe('1.5 GB'));
  it('shows zero plainly', () => expect(formatBytes(0)).toBe('0 B'));
});
