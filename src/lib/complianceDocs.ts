import { useCmsDocuments } from './cms/store';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Link to a Console-managed compliance document, matched by title (e.g.
 * "Investor Grievance" in Console → Compliance). Uses the latest uploaded file;
 * if none has been uploaded yet, falls back to the given built-in link.
 */
export function useComplianceDocUrl(title: string, fallback: string): string {
  const docs = useCmsDocuments();
  const wanted = norm(title);
  const match = docs
    .filter(
      (d) =>
        d.category === 'Compliance & disclosures' && d.fileUrl && norm(d.title).includes(wanted),
    )
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0];
  return match?.fileUrl ?? fallback;
}
