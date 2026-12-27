import type { BillState, Person } from "./bill-splitter";

export function createSampleBillState(): BillState {
  const people: Person[] = [
    { id: "p-alex", name: "Alex" },
    { id: "p-sam", name: "Sam" },
    { id: "p-jordan", name: "Jordan" },
  ];

  return {
    title: "Dinner at Din Tai Fung",
    people,
    items: [
      {
        id: "i-xlb",
        name: "Kurobuta Pork Xiao Long Bao",
        priceCents: 1850,
        shares: { "p-alex": 1, "p-sam": 1, "p-jordan": 1 },
      },
      {
        id: "i-cucumbers",
        name: "Cucumber Salad",
        priceCents: 950,
        shares: { "p-alex": 1, "p-sam": 1, "p-jordan": 1 },
      },
      {
        id: "i-noodles",
        name: "Spicy Wontons & Noodles",
        priceCents: 1700,
        shares: { "p-alex": 1 },
      },
      {
        id: "i-fried-rice",
        name: "Shrimp Fried Rice",
        priceCents: 2150,
        shares: { "p-sam": 1, "p-jordan": 1 },
      },
      {
        id: "i-beans",
        name: "Garlic String Beans",
        priceCents: 1550,
        shares: { "p-alex": 1, "p-sam": 1 },
      },
      {
        id: "i-tea",
        name: "Boba Milk Tea",
        priceCents: 650,
        shares: { "p-jordan": 1 },
      },
    ],
    paidById: "p-alex",
    taxMode: "amount",
    taxValue: 907,
    tipMode: "percent",
    tipValue: 20,
    tipBasis: "subtotal",
    feeCents: 0,
    discountCents: 0,
    extrasSplitMode: "proportional",
  };
}
