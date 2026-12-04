"use client";

type LocalAudioImportProps = {
  disabled?: boolean;
  onFilesSelected: (files: FileList | File[] | null) => Promise<void>;
  testId?: string;
};

/**
 * Soqaro Lite plays online upstream tracks directly and deprecates local
 * audio file uploads.
 */
export function LocalAudioImport(_props: LocalAudioImportProps) {
  return null;
}
