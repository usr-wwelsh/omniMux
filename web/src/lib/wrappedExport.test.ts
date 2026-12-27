import { describe, it, expect, vi, afterEach } from 'vitest';
import { saveImages } from './wrappedExport';

const files = [new File(['x'], 'a.png', { type: 'image/png' }), new File(['y'], 'b.png', { type: 'image/png' })];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function downloads() {
  const names: string[] = [];
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return names;
}

describe('saving wrapped images', () => {
  it('opens the share sheet when the device can share files', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share, canShare: () => true });

    await saveImages(files);

    expect(share).toHaveBeenCalledWith({ files });
  });

  it('downloads every image when sharing is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const names = downloads();

    await saveImages(files);

    expect(names).toEqual(['a.png', 'b.png']);
  });

  it('downloads nothing when the share sheet is dismissed', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('no', 'AbortError'));
    vi.stubGlobal('navigator', { share, canShare: () => true });
    const names = downloads();

    await saveImages(files);

    expect(names).toEqual([]);
  });
});
