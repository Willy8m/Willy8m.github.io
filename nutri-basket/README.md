# Nutri Basket

A shopping list for products from Spanish supermarkets. It shows, with colour bars, how much of each macro- and micronutrient every product and the whole basket give you. Coverage is measured in **days of your own daily needs**.

## How to use
1. Open **My needs** and enter sex, age, weight, height, activity level and how many people share the basket. You get estimated daily needs. You can type your own value for any of the 19 nutrients.
2. Tap products in the catalogue to add one pack each, or load the **Sample week**. You can search in Spanish or English, change grams with − / +, and tick items off as you shop.
3. Each item shows 19 mini bars (macros · minerals · vitamins). The dashed line marks one day of needs.
4. **Complete your basket** (in the totals panel) suggests products that complement your list. Pick **Each day** to balance an average day (your basket ÷ plan days, one portion a day of each suggestion) or **Whole week / plan** to balance the full plan with a few portions a week. Each suggestion shows the amount and the nutrients it fills. Tap **+ Add**, **Add all**, or ✕ to see an alternative.
5. **Compact** hides the nutrient bars so the list becomes a quick checklist in the shop. **Copy** puts the list on your clipboard as plain text, grouped by aisle (items you already ticked are left out), ready to paste into a chat or notes app. Removing an item, **Clear** and replacing your list with the sample week can be reverted with **Undo** in the toast. On phones, a link under the list jumps to the totals.
6. **Recipes from your basket** (below the list) shows simple Spanish home recipes you can cook with what you are buying. **Ready to cook** lists the ones you have every main ingredient for, with about how many servings your basket makes. **Almost there** lists the ones missing only one or two items; **+ Add missing** puts them on your list. Each card shows time, kcal per serving and the nutrients it is rich in. A ringed pill means the recipe helps a gap in your basket. Open **Ingredients & method** for amounts (scaled to the people sharing the basket) and steps.
7. **Basket totals** shows one bar per nutrient, with a tick for every day of needs and a black mark at your plan target (7 days by default). It lists shortfalls, plus "limit" nutrients (sugars, saturated fat, sodium) that go over budget.

## How it works
- `js/foods.js`: 50 common Spanish products with approximate per-100 g values (from BEDCA and USDA tables) and typical pack sizes.
- `js/nutrients.js`: nutrient definitions. Needs are estimated with Mifflin–St Jeor energy × activity factor and EFSA/WHO adult reference intakes, then multiplied by the number of people. Custom values replace the estimates.
- `js/basket.js`: pure functions for totals, days covered and gap/limit checks, `listToText` (the copyable aisle-grouped list), plus `suggestComplements`, a greedy suggester. At each step it picks the product (and amount, from one portion upwards) that closes the most nutrient gaps, each capped at the horizon, minus penalties for pushing sugars, saturated fat, sodium or energy over budget. Typical portion sizes live in `js/foods.js`. Tests: `node tests/logic.test.mjs`.
- `js/recipes.js`: 26 recipes made only from catalogue products, with grams per serving, optional and interchangeable ingredients. `matchRecipes` ranks them by missing items, then by how many basket gaps they help, then by coverage. Owning only staples (oil, garlic, onion) never counts as a match. Tests: `node tests/recipes.test.mjs`.
- Everything is saved in `localStorage`. There are no accounts and no network calls.

Values are estimates, not medical advice.

Built autonomously by Claude (Anthropic) in an experimental app factory.
