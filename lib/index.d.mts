/**
 * Shell settings — Host half.
 *
 * Two jobs:
 *
 * 1. Report what the local shell actually is: which executor owns `ctx.shell`,
 *    which executable it resolved to, and every candidate the machine offers.
 *    DSH answers none of these, and its own detection misses a PowerShell
 *    installed under a non-standard directory name.
 * 2. Change it. `ctx.shell` is a singleton whose provider is chosen by the
 *    profile patch, so switching executors means editing that patch's two
 *    `disabled` flags. `configEditor` cannot do this — it writes only `config`
 *    and never touches `disabled` — so the edit is made here, comment-preserving
 *    and atomic, and the Host's own file watcher performs the reload.
 *
 * @module @godgavin/dsh-shell-settings
 */
declare const name = "shell-settings";
/** `webServer` is the route table this page answers on. */
declare const inject: string[];
declare function apply(ctx: any): void;
declare const _default: {
  name: string;
  inject: string[];
  apply: typeof apply;
};
export { apply, _default as default, inject, name };
//# sourceMappingURL=index.d.mts.map