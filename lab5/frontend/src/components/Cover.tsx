import { useEffect, useState } from 'react';

interface CoverProps {
  url?: string | null;
  title: string;
  className?: string;
}

export function Cover({ url, title, className = '' }: CoverProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) {
    return (
      <div className={`cover-fallback ${className}`} aria-label={title}>
        <span>{title.trim().slice(0, 2).toUpperCase() || 'BK'}</span>
      </div>
    );
  }
  return (
    <img
      className={`cover-image ${className}`}
      src={url}
      alt={`Обложка: ${title}`}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
