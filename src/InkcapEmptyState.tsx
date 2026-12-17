import { FileText } from "lucide-react";
import { useId, type ReactNode } from "react";

/** One thing the empty editor offers: a text row with its shortcut at the end. */
export type EmptyStateAction = {
  label: string;
  onSelect: () => void;
  /** Key labels, such as ["Ctrl", "K"], drawn as quiet hints. */
  keys?: readonly string[] | undefined;
  disabled?: boolean;
  title?: string;
};

/** A file the empty editor offers to open or start with. */
export type EmptyStateFile = { name: string; onSelect: () => void };

/**
 * Inkcap's own empty editor: a short title, a few real actions as text rows
 * with their shortcuts, and the files that are already here. No art, no
 * filled buttons.
 */
export function InkcapEmptyState({
  title,
  description,
  actions,
  filesLabel,
  files,
}: {
  title: string;
  description: ReactNode;
  actions: readonly EmptyStateAction[];
  filesLabel: string;
  files: readonly EmptyStateFile[];
}) {
  const id = useId();
  return (
    <section className="inkcap-empty" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="inkcap-empty-title">
        {title}
      </h2>
      <p className="inkcap-empty-description">{description}</p>
      {actions.length > 0 ? (
        <ul className="inkcap-empty-list" aria-label="Actions">
          {actions.map((action) => (
            <li key={action.label}>
              <button
                type="button"
                className="inkcap-empty-row"
                disabled={action.disabled}
                title={action.title}
                onClick={action.onSelect}
              >
                <span className="inkcap-empty-label">{action.label}</span>
                {action.keys ? (
                  <span className="inkcap-empty-keys" aria-hidden="true">
                    {action.keys.map((key) => (
                      <kbd key={key}>{key}</kbd>
                    ))}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {files.length > 0 ? (
        <div className="inkcap-empty-files">
          <h3 className="inkcap-empty-heading">{filesLabel}</h3>
          <ul className="inkcap-empty-list">
            {files.map((file) => (
              <li key={file.name}>
                <button
                  type="button"
                  className="inkcap-empty-row"
                  onClick={file.onSelect}
                >
                  <FileText aria-hidden="true" />
                  <span className="inkcap-empty-label">{file.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
