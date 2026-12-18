import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuPopup,
  DropdownMenuPortal,
  DropdownMenuPositioner,
  DropdownMenuSeparator,
} from "@fungi.computer/caps/components/dropdown-menu";
import { Fragment, useMemo } from "react";

/** One row of a context menu; a shortcut is the hint editors print on the right. */
export type EntryMenuItem = Readonly<{
  label: string;
  onSelect: () => void;
  shortcut?: string;
  destructive?: boolean;
  disabled?: boolean;
}>;

/** Groups are split by a separator, as VS Code and Zed group their menus. */
export type EntryMenuGroups = readonly (readonly EntryMenuItem[])[];

export type MenuAnchor = Readonly<{
  top: number;
  left: number;
  width: number;
  height: number;
}>;

/**
 * The one context menu Inkcap shows for tree rows and tabs: a Caps menu
 * placed at the pointer (or the row's button), closed by Escape or a choice.
 */
export function EntryMenu({
  anchor,
  label,
  groups,
  onClose,
}: {
  anchor: MenuAnchor;
  label: string;
  groups: EntryMenuGroups;
  onClose: () => void;
}): React.JSX.Element {
  const virtual = useMemo(
    () => ({
      getBoundingClientRect: () =>
        DOMRect.fromRect({
          x: anchor.left,
          y: anchor.top,
          width: anchor.width,
          height: anchor.height,
        }),
    }),
    [anchor],
  );
  const visible = groups.filter((group) => group.length > 0);
  return (
    <DropdownMenu
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DropdownMenuPortal>
        <DropdownMenuPositioner
          anchor={virtual}
          side="bottom"
          align="start"
          sideOffset={2}
        >
          <DropdownMenuPopup
            className="inkcap-menu inkcap-context-menu"
            aria-label={label}
            data-file-tree-context-menu-root="true"
          >
            {visible.map((group, index) => (
              <Fragment key={group.map((item) => item.label).join("|")}>
                {index > 0 ? <DropdownMenuSeparator /> : null}
                {group.map((item) => (
                  <DropdownMenuItem
                    key={item.label}
                    variant={item.destructive ? "destructive" : "default"}
                    disabled={item.disabled}
                    onSelect={() => {
                      onClose();
                      item.onSelect();
                    }}
                  >
                    <span className="inkcap-menu-label">{item.label}</span>
                    {item.shortcut ? (
                      <kbd className="inkcap-menu-shortcut">
                        {item.shortcut}
                      </kbd>
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </Fragment>
            ))}
          </DropdownMenuPopup>
        </DropdownMenuPositioner>
      </DropdownMenuPortal>
    </DropdownMenu>
  );
}
