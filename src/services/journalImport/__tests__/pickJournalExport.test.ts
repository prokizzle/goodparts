const mockGetDocumentAsync = jest.fn();
const mockBytes = jest.fn();
const mockDelete = jest.fn();
const mockSize = jest.fn();
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (...args: unknown[]) => mockGetDocumentAsync(...args) }));
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    get size() {
      return mockSize(uri);
    },
    bytes: () => mockBytes(uri),
    delete: () => mockDelete(uri),
  })),
}));

import { MAX_EXPORT_FILE_BYTES, pickJournalExport } from '../pickJournalExport';

const asset = { uri: 'file:///cache/Journal.json', name: 'Journal.json', mimeType: 'application/json', size: 10, lastModified: 0 };

beforeEach(() => {
  jest.clearAllMocks();
  mockBytes.mockResolvedValue(new Uint8Array([123, 125]));
  mockSize.mockReturnValue(2);
});

describe('pickJournalExport', () => {
  it('opens the picker for any one file, copied to the cache', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: true, assets: null });
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'canceled' });
    expect(mockGetDocumentAsync).toHaveBeenCalledWith({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  });

  it('reads the picked file and deletes the cached copy', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [asset] });
    await expect(pickJournalExport()).resolves.toEqual({
      kind: 'picked',
      name: 'Journal.json',
      mimeType: 'application/json',
      content: new Uint8Array([123, 125]),
    });
    expect(mockDelete).toHaveBeenCalledWith(asset.uri);
  });

  it('reads a file with no mime type, and keeps going when the cached copy cannot be deleted', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [{ ...asset, mimeType: undefined, size: undefined }] });
    mockDelete.mockImplementation(() => {
      throw new Error('gone');
    });
    await expect(pickJournalExport()).resolves.toMatchObject({ kind: 'picked', mimeType: null });
  });

  it('treats an empty selection as canceled', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [] });
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'canceled' });
  });

  it('refuses a file too large to read, before and after reading', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [{ ...asset, size: MAX_EXPORT_FILE_BYTES + 1 }] });
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'too_big' });
    expect(mockBytes).not.toHaveBeenCalled();
    // Refused unread, yet the picker already copied the journal into the cache: it goes too.
    expect(mockDelete).toHaveBeenCalledWith(asset.uri);
    mockDelete.mockClear();

    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [{ ...asset, size: undefined }] });
    mockBytes.mockResolvedValue({ length: MAX_EXPORT_FILE_BYTES + 1 });
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'too_big' });
    expect(mockDelete).toHaveBeenCalledWith(asset.uri);
  });

  it('refuses an over-cap file unread when the picker reports no size, from the cached copy\'s own size', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [{ ...asset, size: undefined }] });
    mockSize.mockReturnValue(MAX_EXPORT_FILE_BYTES + 1);
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'too_big' });
    expect(mockBytes).not.toHaveBeenCalled();
    expect(mockDelete).toHaveBeenCalledWith(asset.uri);
  });

  it('refuses a file unread when neither the picker nor the cached copy reports a size', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [{ ...asset, size: undefined }] });
    mockSize.mockReturnValue(null);
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'unreadable' });
    expect(mockBytes).not.toHaveBeenCalled();
    expect(mockDelete).toHaveBeenCalledWith(asset.uri);
    mockDelete.mockClear();

    mockSize.mockReturnValue(Number.NaN);
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'unreadable' });
    expect(mockBytes).not.toHaveBeenCalled();
    expect(mockDelete).toHaveBeenCalledWith(asset.uri);
  });

  it('trusts the larger of the reported and cached sizes', async () => {
    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [asset] });
    mockSize.mockReturnValue(MAX_EXPORT_FILE_BYTES + 1);
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'too_big' });
    expect(mockBytes).not.toHaveBeenCalled();
  });

  it('reports a picker or read failure as unreadable', async () => {
    mockGetDocumentAsync.mockRejectedValue(new Error('picker'));
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'unreadable' });

    mockGetDocumentAsync.mockResolvedValue({ canceled: false, assets: [asset] });
    mockBytes.mockRejectedValue(new Error('read'));
    await expect(pickJournalExport()).resolves.toEqual({ kind: 'unreadable' });
    expect(mockDelete).toHaveBeenCalled();
  });
});
