import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";

export type PixelBackup = {
  id: string;
  name: string;
  products: string[];
  eventCount: number;
  createdAt: string;
};

type PixelBackupsSnapshot = {
  backups: PixelBackup[];
  products: string[];
};

export const listPixelBackups = createServerFn({ method: "GET" })
  .middleware([requirePlatformAccess])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("mousefy_list_pixel_backups" as never);
    if (error || !data) throw new Error("Não foi possível carregar os backups de pixel.");
    return data as unknown as PixelBackupsSnapshot;
  });

export const createPixelBackup = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      name: z.string().trim().min(1).max(80),
      products: z.array(z.string().min(1).max(120)).min(1).max(100),
    }),
  )
  .handler(async ({ context, data }) => {
    const { data: id, error } = await context.supabase.rpc(
      "mousefy_create_pixel_backup" as never,
      { p_name: data.name, p_products: data.products } as never,
    );
    if (error?.code === "22023") throw new Error("Confira o nome e os produtos selecionados.");
    if (error || typeof id !== "string") throw new Error("Não foi possível criar o backup.");
    return { id };
  });

export const importPixelBackupEvents = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(z.object({ backupId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const { data: importedCount, error } = await context.supabase.rpc(
      "mousefy_import_pixel_backup_events" as never,
      { p_backup: data.backupId } as never,
    );
    if (error?.code === "P0002") throw new Error("Backup de pixel não encontrado.");
    if (error || typeof importedCount !== "number") {
      throw new Error("Não foi possível importar as vendas para o backup.");
    }
    return { importedCount };
  });
