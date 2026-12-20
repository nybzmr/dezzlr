# Local walkthrough

Follow the [local setup](README.md#run-locally) with a dedicated seeded database, simulated payments, console SMS and push disabled. Keep the customer, owner, staff and admin in separate browser profiles. Use the development fixtures or quick-fill controls. These steps describe expected behavior.

1. **Publish a listing.** In the merchant portal, select a verified shop and create an active listing with stock and a pickup period covering the current time. Check portion, dietary and allergen details. Assign the counter user to the location.
2. **Find the shop.** In the customer site choose a nearby Lakhimpur area, filter by diet and open the shop. Check that the item, quantity, pickup window, fee and total survive review. On a new account complete the development phone verification prompt.
3. **Release and retry.** Reserve, release the unpaid hold and refresh stock. Reserve again, simulate payment failure and retry while the hold remains valid. After success check that the customer has a QR and pickup code and cannot cancel.
4. **Collect once.** In the staff portal inspect the credential. Check items before confirming. Refresh the customer order and verify collection. Attempt a second handover using the other credential and expect rejection. Check the merchant payable.
5. **Resolve a problem.** On the collected fixture order report wrong food within the dispute window. Review the held payable, resolve for the customer in admin and check the processed refund including fees. Verify the void or adjustment in merchant finance.
6. **Check a shop cancellation.** Create a separate confirmed order. Cancel it as the owner before collection. Verify that handover is unavailable and follow the full refund through processing.

If an order remains pending, inspect the API, worker and payment records using the [failure guide](docs/CONSISTENCY.md). For automated browser coverage see [test scope](docs/review/HISTORY.md#phase-5).
