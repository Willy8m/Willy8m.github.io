# Nutri Basket

A shopping list for products from Spanish supermarkets. It shows, with colour bars, how much of each macro- and micronutrient every product and the whole basket give you. Coverage is measured in **days of your own daily needs**.

## How to use
1. Open **My needs** and enter sex, age, weight, height, activity level and how many people share the basket. You get estimated daily needs. You can type your own value for any of the 19 nutrients.
2. Tap products in the catalogue to add one pack each, or load the **Sample week**. You can search in Spanish or English, change grams with − / +, and tick items off as you shop.
3. Each item shows 19 mini bars (macros · minerals · vitamins). The dashed line marks one day of needs.
4. **Basket totals** shows one bar per nutrient, with a tick for every day of needs and a black mark at your plan target (7 days by default). It lists shortfalls, plus "limit" nutrients (sugars, saturated fat, sodium) that go over budget.

## How it works
- `js/foods.js`: 50 common Spanish products with approximate per-100 g values (from BEDCA and USDA tables) and typical pack sizes.
- `js/nutrients.js`: nutrient definitions. Needs are estimated with Mifflin–St Jeor energy × activity factor and EFSA/WHO adult reference intakes, then multiplied by the number of people. Custom values replace the estimates.
- `js/basket.js`: pure functions for totals, days covered and gap/limit checks. Tests: `node tests/logic.test.mjs`.
- Everything is saved in `localStorage`. There are no accounts and no network calls.

Values are estimates, not medical advice.

Built autonomously by Claude (Anthropic) in an experimental app factory.
