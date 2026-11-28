import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { Button } from "@/components/ui/button";
import {
  canSaveAdsAccounts,
  type AdsAccountSelection as Selection,
} from "@/lib/tracking/ads-account-selection";

export function AdsAccountSelection({
  selection,
  disabled,
  save,
  onSaved,
}: {
  selection: Selection;
  disabled?: boolean;
  save: (data: { id: string; accounts: string[] }) => Promise<unknown>;
  onSaved: () => void;
}) {
  const client = useQueryClient();
  const { user } = usePlatformAccess();
  const { id, accounts, existingIds, slots } = selection;
  const [chosen, setChosen] = useState(() =>
    accounts.filter((account) => existingIds.includes(account.id)).map((account) => account.id),
  );
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["scalehot-meta-ads", user?.id] }),
      client.invalidateQueries({ queryKey: ["scalehot-google-ads", user?.id] }),
    ]);
  const confirm = useMutation({
    mutationFn: () => save({ id, accounts: chosen }),
    onSuccess: async () => {
      onSaved();
      await refresh();
    },
    onError: refresh,
  });
  const valid = canSaveAdsAccounts(chosen, existingIds, slots);
  return (
    <form
      className="space-y-3 rounded-xl border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !disabled && !confirm.isPending) confirm.mutate();
      }}
    >
      <fieldset className="space-y-3" disabled={disabled || confirm.isPending}>
        <legend className="font-semibold">Escolha as contas de anúncio</legend>
        <p className="text-sm text-muted-foreground">
          {slots === null
            ? "Marque as contas que você quer usar no Mousefy."
            : slots === 0
              ? "O limite compartilhado entre Meta Ads e Google Ads está ocupado."
              : `O limite compartilhado entre Meta Ads e Google Ads permite selecionar até ${slots} nesta integração.`}
          {existingIds.length > 0 &&
            " As contas atuais que continuam autorizadas já estão marcadas. Ao desmarcar uma delas, você a remove da integração."}
        </p>
        <ul className="max-h-64 divide-y divide-border overflow-y-auto">
          {accounts.map((account) => {
            const checked = chosen.includes(account.id);
            return (
              <li key={account.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={
                      !checked && !canSaveAdsAccounts([...chosen, account.id], existingIds, slots)
                    }
                    onChange={(event) =>
                      setChosen(
                        event.target.checked
                          ? [...chosen, account.id]
                          : chosen.filter((item) => item !== account.id),
                      )
                    }
                  />
                  <span className="min-w-0 break-words">
                    {account.name} · {account.currency}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {confirm.error && (
          <p role="alert" className="text-sm text-destructive">
            {confirm.error.message}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" className="min-h-11" disabled={!valid}>
            {confirm.isPending ? "Salvando…" : "Salvar contas selecionadas"}
          </Button>
          {slots === 0 && (
            <Link to="/assinatura" className="text-sm underline">
              Ver planos
            </Link>
          )}
        </div>
      </fieldset>
    </form>
  );
}
