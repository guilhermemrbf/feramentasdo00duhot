import {createRoot} from "react-dom/client";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import "@/styles.css";
import "@/routes/mousehot-settings.css";
import {ReferralCard} from "@/components/settings/ReferralCard";
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={new QueryClient()}><main className="settings-page"><small>CONFIGURAÇÕES  /  PRÉVIA COM DADOS DE EXEMPLO</small><ReferralCard userId="fixture"/></main></QueryClientProvider>);
