type Props = {
  className: string;
  disabled: boolean;
  onImport: (file: File) => Promise<void>;
};

export function MousefyConnectReceiptInput({ className, disabled, onImport }: Props) {
  return (
    <label className={className}>
      Importar confirmação do Mousefy Connect
      <input
        type="file"
        accept=".json,application/json"
        className="ml-2 max-w-52"
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void onImport(file);
        }}
      />
    </label>
  );
}
