import type { SyntaxColorScheme } from "./useSyntaxColorScheme.js";
import { useQuery } from "@tanstack/react-query";
import { EditProvider, File as DiffsFile } from "@pierre/diffs/react";
import { Editor } from "@pierre/diffs/edit";
import { Button } from "@fungi.computer/caps/components/button";
import { EditorLoading } from "./editor-loading.js";
import {
  inkcapSyntaxThemes,
  syntaxHighlighterQuery,
  type SyntaxHighlightLoadError,
} from "./syntax-themes.js";

/** Initialize both palettes before the editable renderer can switch between them. */
export function SyntaxEditor({
  file,
  editorOptions,
  theme,
  narrow,
}: {
  file: { name: string; contents: string };
  editorOptions: NonNullable<Parameters<typeof DiffsFile>[0]["editorOptions"]>;
  theme: SyntaxColorScheme;
  narrow: boolean;
}) {
  const highlighter = useQuery<boolean, SyntaxHighlightLoadError>(
    syntaxHighlighterQuery(),
  );
  if (highlighter.isError)
    return (
      <Button
        onClick={() => {
          void highlighter.refetch();
        }}
      >
        Retry code colors
      </Button>
    );
  if (highlighter.isPending) return <EditorLoading />;
  return (
    <div className="inkcap-code">
      <EditProvider createEditor={(options) => new Editor(options)}>
        <DiffsFile
          file={file}
          edit
          editorOptions={editorOptions}
          options={{
            disableFileHeader: true,
            overflow: narrow ? "wrap" : "scroll",
            themeType: theme,
            theme: inkcapSyntaxThemes[theme],
          }}
        />
      </EditProvider>
    </div>
  );
}
