# Local walkthrough

Developers and testers use this walkthrough to verify a local sale, pickup and refund.

The [local setup](README.md#run-locally) uses a disposable database, simulated payments and console SMS. Each role uses a separate browser profile with a [fixture account](DEV_ACCOUNTS.md).

1. A verified shop publishes a listing with a current pickup window and assigns a staff member to its location.
2. A customer filters by diet and checks portion, allergen, quantity, fee and total. A new account completes phone verification before reservation.
3. The customer releases an unpaid hold. The quantity becomes available again. A second reservation supports a simulated decline and retry before expiry.
4. Successful payment displays a QR ticket and code. The customer cannot cancel. Staff inspect the ticket and confirm handover. A second attempt using the code fails. The merchant sees one payable.
5. The customer reports wrong food within the dispute window. An administrator resolves the case for the customer. The full charge returns and the payable becomes void or receives an adjustment.
6. On a separate confirmed order, the merchant cancels before handover. Collection fails and a full refund enters processing.

The [failure guide](docs/CONSISTENCY.md) describes pending orders and interrupted payments.
