/**
 * Shell settings — Client half.
 *
 * A settings page that answers three questions the product otherwise leaves to
 * log reading: which shell executor is running, which executable it resolved,
 * and how to change either. Switching is a single click, and the page says
 * plainly what the sandbox allows before the user discovers it the hard way.
 *
 * @module @godgavin/dsh-shell-settings/client
 */
declare const name = "dsh-shell-settings-client";
/** Only slots and locale are needed: the Host half owns the HTTP routes. */
declare const inject: string[];
declare function ShellSettingsSection(props: {
  t: (key: string) => string;
}): React.ReactElement;
declare function apply(ctx: any): void;
export { ShellSettingsSection, apply, inject, name };
//# sourceMappingURL=client.d.ts.map