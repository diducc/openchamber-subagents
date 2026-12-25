import { isRecord } from '@/lib/utils';

export function getPatchText(value: unknown): string | undefined {
    const patch = typeof value === 'string' ? value : isRecord(value) ? value.patch : undefined;
    return typeof patch === 'string' && /\S/.test(patch) ? patch : undefined;
}

export function getApplyPatchFilePath(file: unknown): string | null {
    if (!isRecord(file)) return null;
    return typeof file.file === 'string'
        ? file.file
        : typeof file.movePath === 'string'
            ? file.movePath
            : typeof file.filePath === 'string'
                ? file.filePath
                : typeof file.relativePath === 'string'
                    ? file.relativePath
                    : typeof file.path === 'string'
                        ? file.path
                        : null;
}

export function getToolFallbackDiff(metadata: Record<string, unknown> | undefined): string | undefined {
    const fileDiff = isRecord(metadata?.filediff) ? metadata.filediff : undefined;
    return getPatchText(metadata?.patch)
        ?? getPatchText(metadata?.diff)
        ?? getPatchText(fileDiff?.patch)
        ?? getPatchText(fileDiff?.diff);
}
