import { ImagePlus } from 'lucide-react';

/** 사진 추가: the small round to the left of the big camera (We Now, TODAY, a group's map). */
export default function PhotoUploadButton({ className, onOpen }: { className: string; onOpen(): void }) {
  return (
    <button type="button" className={className} aria-label="사진 추가" onClick={onOpen}>
      <ImagePlus strokeWidth={2.2} aria-hidden />
    </button>
  );
}
