export const planDetails: Record<
  string,
  {
    name: string;
    pitch: string;
    landingPrice: string | null;
    instagram: number;
    ads: number;
    telegram: number;
    pixels: number;
    webhooks: number;
  }
> = {
  "b51f6f0f-4d23-48c8-a2e7-1037849aa8a9": {
    name: "Essencial",
    landingPrice: "R$ 49,90",
    pitch: "Para quem está começando a agendar e medir campanhas.",
    instagram: 50,
    ads: 3,
    telegram: 3,
    pixels: 20,
    webhooks: 20,
  },
  "26a29855-68aa-4a80-bd53-2200ce44c471": {
    name: "Crescimento",
    landingPrice: "R$ 89,90",
    pitch: "Duplique a capacidade de perfis do Essencial.",
    instagram: 100,
    ads: 5,
    telegram: 5,
    pixels: 50,
    webhooks: 50,
  },
  "44aa1915-be2f-4b0c-b386-7b75181c23eb": {
    name: "Pro",
    landingPrice: "R$ 129,90",
    pitch: "Gerencie 50 perfis a mais que no Crescimento.",
    instagram: 150,
    ads: 8,
    telegram: 8,
    pixels: 100,
    webhooks: 100,
  },
  "66b2964c-c281-4c8c-b902-ced6d567bcbd": {
    name: "Escala",
    landingPrice: null,
    pitch: "Reúna até mil perfis na mesma operação.",
    instagram: 1000,
    ads: 15,
    telegram: 15,
    pixels: 300,
    webhooks: 300,
  },
};
