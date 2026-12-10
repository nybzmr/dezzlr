import { DisputeKind, SupportedLocale } from '@dezzlr/shared';

export const TRANSLATIONS = {
  en: {
    // Common & Locale
    langToggleLabel: 'हिन्दी',
    close: 'Close',
    cancel: 'Cancel',
    submit: 'Submit',
    submitting: 'Submitting...',
    loading: 'Loading...',

    // Pricing Breakdown
    foodPrice: 'Food price',
    platformFee: 'Platform fee',
    platformFeeTax: 'Platform fee tax',
    totalToPayNow: 'Total to pay now',
    eachLabel: 'each',
    prepaidOnlineSummary: 'Prepaid online — nothing is paid at the counter',
    prepaidFeedTag: 'Prepay online',

    // Policy Notice
    policyLine1: 'Missed pickup: the store decides whether to refund the food price.',
    policyLine2: 'The platform fee is never refunded for missed pickups.',
    viewFullPolicy: 'View full cancellation & no-show policy',
    fullPolicyTitle: 'Cancellation & No-Show Policy',
    cancellationPolicyHeading: 'Cancellation Policy',
    noShowPolicyHeading: 'Missed Pickup (No-Show) Policy',
    grievanceHeading: 'Grievance Officer',

    // Discover & Cart
    reservationSummary: 'Reservation Summary',
    addToReservation: 'Add to Reservation',
    reserveAndPayNow: 'Reserve & Pay Now',
    lockingInventory: 'Locking Inventory...',
    signInToReserve: 'Sign In to Reserve',
    payLabel: 'Pay',
    foodShort: 'Food',
    feeShort: 'Fee',

    // Phone Verification Gate
    verifyPhoneTitle: 'Verify your phone to reserve',
    verifyPhoneSubtitle:
      'Phone OTP verification is required before locking a reservation hold.',
    phonePlaceholder: '10-digit mobile or +91...',
    sendOtp: 'Send OTP',
    sendingOtp: 'Sending OTP...',
    otpPlaceholder: 'Enter 6-digit OTP',
    verifyAndRetryReserve: 'Verify & Complete Reservation',
    verifyingOtp: 'Verifying...',
    resendOtp: 'Resend OTP',
    changeNumber: 'Change number',
    otpSentTo: 'OTP sent to',
    devOtpHint: 'Dev OTP',

    // Orders Page
    ordersPageTitle: 'Reservations & QR Tickets',
    refresh: 'Refresh',
    signInOrdersPrompt:
      'Sign in to view reservations, complete online payments, and access QR pickup tickets.',
    signInRegister: 'Sign In / Register',
    noOrdersYet: 'No reservations yet. Browse surplus deals in Lakhimpur!',
    receiptPrefix: 'Receipt',
    holdLabel: 'Hold',
    cancelHold: 'Cancel Hold',
    payNowButton: 'Pay Now',
    retryPaymentButton: 'Retry Payment',
    initiatingPayment: 'Opening Checkout...',
    checkingPaymentStatus: 'Checking payment status...',
    paymentConfirmedMessage: 'Payment confirmed! Show your QR ticket at pickup.',
    paymentModalClosed: 'Payment not completed, you can retry until',
    holdExpiredMessage: 'Reservation hold expired before payment was completed.',
    paymentVerifyFailed: 'Could not verify payment automatically. Please wait or retry.',
    cancelledBeforeCutoff:
      'Reservation cancelled before cutoff; full refund queued.',
    cancelledLateDecisionPending:
      'Reservation cancelled inside cutoff; store decision on food refund is pending.',
    cancelledHoldReleased:
      'Reservation cancelled and held stock returned to store.',

    // Confirmed QR Ticket
    pickupTicketTitle: 'Single-Use Pickup Ticket',
    pickupWindowEndsIn: 'Pickup window ends in',
    pickupWindowEnded: 'Pickup window ended',
    copyQrToken: 'Copy QR Token',
    qrTokenCopied: 'QR Token Copied!',
    cancelOrder: 'Cancel',

    // Status Badges
    status_RESERVED: 'Reserved',
    status_FEE_PENDING: 'Payment pending',
    status_PAYMENT_PENDING: 'Awaiting payment',
    status_CONFIRMED: 'Confirmed',
    status_COLLECTED: 'Collected',
    status_EXPIRED: 'Hold expired',
    status_CANCELLED: 'Cancelled',
    status_MERCHANT_CANCELLED: 'Cancelled by store',
    status_FOOD_SAFETY_BLOCKED: 'Safety refund',
    status_NO_SHOW: 'Missed pickup',
    status_NO_SHOW_FORFEITED: 'No-show forfeited',
    status_REFUND_REQUIRED: 'Refund processing',
    status_REFUNDED: 'Refunded',

    // Status & Money Explanations
    noShowPendingTitle: 'Missed pickup — store decision pending',
    noShowDeadlineLabel: 'Store decision deadline',
    noShowPendingNote:
      'The store decides whether to refund your food price. Platform fee is not refunded for missed pickups.',
    noShowForfeitedTitle: 'Store kept the food payment',
    noShowForfeitedDetail:
      'The store marked this order unsold. Food payment was kept by the store and the platform fee was retained.',
    refundedLabel: 'Refunded',
    ofPaidLabel: 'of',
    platformFeeRetained: 'Platform fee retained',
    refundProcessingMessage:
      'Your refund is queued and will be credited automatically.',
    lateCancelPendingTitle: 'Late cancellation — store decision pending',
    collectedLabel: 'Collected',

    // Disputes
    reportProblem: 'Report a problem',
    disputeModalTitle: 'Report a Problem',
    disputeDeadlineNotice: 'Disputes can be opened until',
    disputeIssueType: 'Issue type',
    disputeDescriptionLabel: 'Describe what happened',
    disputeDescriptionPlaceholder:
      'Provide details (at least 3 characters) to help our team review...',
    submitDispute: 'Submit Report',
    disputeSubmitted: 'Problem report submitted. Our team will review it shortly.',
    disputeExistingTitle: 'Problem Report',
    disputeStatus_OPEN: 'Under review',
    disputeStatus_RESOLVED_CUSTOMER: 'Resolved in your favour',
    disputeStatus_RESOLVED_MERCHANT: 'Resolved for store',
    disputeKind_I_WAS_THERE: 'I was at the store on time',
    disputeKind_STORE_CLOSED: 'Store was closed',
    disputeKind_WRONG_FOOD: 'Wrong or missing food',
    disputeKind_OTHER: 'Other issue',
    disputeResolutionLabel: 'Resolution',

    // Simulator (DEV + simulated only)
    sandboxCheckoutTitle: 'Simulated Checkout (Dev Only)',
    sandboxOutcomeLabel: 'Sandbox Test Outcome',
    confirmSimulatedPayment: 'Simulate Payment',
    simOutcomeSuccess: 'Success — Pay Total & Issue QR',
    simOutcomeFailure: 'Failure — Release Stock',
    simOutcomeDuplicate: 'Duplicate Webhook Idempotency',
    simOutcomeDelayed: 'Delayed Capture After Expiry — Auto-Refund',

    // Fallback Errors
    reserveFailedFallback: 'Could not complete reservation. Stock may have changed.',
    loadOrdersFailed: 'Failed to load reservations',
    paymentInitFailed: 'Payment initiation failed',
    cancelFailed: 'Could not cancel reservation',
    otpSendFailed: 'Could not send OTP',
    otpVerifyFailed: 'OTP verification failed',
    disputeSubmitFailed: 'Could not submit report',
  },
  hi: {
    // Common & Locale
    langToggleLabel: 'English',
    close: 'बंद करें',
    cancel: 'रद्द करें',
    submit: 'जमा करें',
    submitting: 'जमा हो रहा है...',
    loading: 'लोड हो रहा है...',

    // Pricing Breakdown
    foodPrice: 'भोजन मूल्य',
    platformFee: 'प्लेटफ़ॉर्म शुल्क',
    platformFeeTax: 'प्लेटफ़ॉर्म शुल्क कर',
    totalToPayNow: 'अभी कुल भुगतान',
    eachLabel: 'प्रति आइटम',
    prepaidOnlineSummary: 'ऑनलाइन भुगतान पूर्ण — पिकअप पर कुछ नहीं देना है',
    prepaidFeedTag: 'ऑनलाइन भुगतान',

    // Policy Notice
    policyLine1: 'पिकअप छूटने पर: भोजन मूल्य रिफंड करना है या नहीं, यह स्टोर तय करेगा।',
    policyLine2: 'छूटे हुए पिकअप पर प्लेटफ़ॉर्म शुल्क कभी रिफंड नहीं किया जाता।',
    viewFullPolicy: 'पूरी रद्दीकरण और नो-शो नीति देखें',
    fullPolicyTitle: 'रद्दीकरण और नो-शो नीति',
    cancellationPolicyHeading: 'रद्दीकरण नीति',
    noShowPolicyHeading: 'छूटा हुआ पिकअप (नो-शो) नीति',
    grievanceHeading: 'शिकायत अधिकारी',

    // Discover & Cart
    reservationSummary: 'आरक्षण सारांश',
    addToReservation: 'आरक्षण में जोड़ें',
    reserveAndPayNow: 'आरक्षित करें और भुगतान करें',
    lockingInventory: 'इन्वेंटरी लॉक हो रही है...',
    signInToReserve: 'आरक्षण के लिए साइन इन करें',
    payLabel: 'भुगतान',
    foodShort: 'भोजन',
    feeShort: 'शुल्क',

    // Phone Verification Gate
    verifyPhoneTitle: 'आरक्षण के लिए फ़ोन सत्यापित करें',
    verifyPhoneSubtitle:
      'आरक्षण होल्ड लॉक करने से पहले फ़ोन OTP सत्यापन आवश्यक है।',
    phonePlaceholder: '10-अंकीय मोबाइल या +91...',
    sendOtp: 'OTP भेजें',
    sendingOtp: 'OTP भेजा जा रहा है...',
    otpPlaceholder: '6-अंकीय OTP दर्ज करें',
    verifyAndRetryReserve: 'सत्यापित करें और आरक्षण पूरा करें',
    verifyingOtp: 'सत्यापन हो रहा है...',
    resendOtp: 'OTP फिर भेजें',
    changeNumber: 'नंबर बदलें',
    otpSentTo: 'OTP भेजा गया:',
    devOtpHint: 'डेव OTP',

    // Orders Page
    ordersPageTitle: 'आरक्षण और QR टिकट',
    refresh: 'रीफ़्रेश',
    signInOrdersPrompt:
      'आरक्षण देखने, ऑनलाइन भुगतान करने और QR पिकअप टिकट पाने के लिए साइन इन करें।',
    signInRegister: 'साइन इन / रजिस्टर',
    noOrdersYet: 'अभी कोई आरक्षण नहीं है। लखीमपुर में अधिशेष डील्स देखें!',
    receiptPrefix: 'रसीद',
    holdLabel: 'होल्ड',
    cancelHold: 'होल्ड रद्द करें',
    payNowButton: 'अभी भुगतान करें',
    retryPaymentButton: 'भुगतान फिर से करें',
    initiatingPayment: 'चेकआउट खुल रहा है...',
    checkingPaymentStatus: 'भुगतान स्थिति की जांच हो रही है...',
    paymentConfirmedMessage: 'भुगतान की पुष्टि हो गई! पिकअप पर अपना QR टिकट दिखाएं।',
    paymentModalClosed: 'भुगतान पूरा नहीं हुआ, आप इस समय तक फिर प्रयास कर सकते हैं:',
    holdExpiredMessage: 'भुगतान पूरा होने से पहले आरक्षण होल्ड समाप्त हो गया।',
    paymentVerifyFailed: 'भुगतान स्वतः सत्यापित नहीं हो सका। कृपया प्रतीक्षा करें या पुनः प्रयास करें।',
    cancelledBeforeCutoff: 'समय-सीमा से पहले आरक्षण रद्द; पूरा रिफंड कतार में है।',
    cancelledLateDecisionPending:
      'समय-सीमा के बाद रद्द; भोजन रिफंड पर स्टोर का निर्णय लंबित है।',
    cancelledHoldReleased: 'आरक्षण रद्द किया गया और स्टॉक स्टोर को लौटाया गया।',

    // Confirmed QR Ticket
    pickupTicketTitle: 'सिंगल-यूज़ पिकअप टिकट',
    pickupWindowEndsIn: 'पिकअप विंडो समाप्त होने में',
    pickupWindowEnded: 'पिकअप विंडो समाप्त हो गई',
    copyQrToken: 'QR टोकन कॉपी करें',
    qrTokenCopied: 'QR टोकन कॉपी हो गया!',
    cancelOrder: 'रद्द करें',

    // Status Badges
    status_RESERVED: 'आरक्षित',
    status_FEE_PENDING: 'भुगतान लंबित',
    status_PAYMENT_PENDING: 'भुगतान प्रतीक्षारत',
    status_CONFIRMED: 'पुष्ट',
    status_COLLECTED: 'पिकअप पूर्ण',
    status_EXPIRED: 'समय समाप्त',
    status_CANCELLED: 'रद्द',
    status_MERCHANT_CANCELLED: 'स्टोर द्वारा रद्द',
    status_FOOD_SAFETY_BLOCKED: 'सुरक्षा रिफंड',
    status_NO_SHOW: 'पिकअप छूटा',
    status_NO_SHOW_FORFEITED: 'भुगतान ज़ब्त',
    status_REFUND_REQUIRED: 'रिफंड प्रक्रिया में',
    status_REFUNDED: 'रिफंड पूर्ण',

    // Status & Money Explanations
    noShowPendingTitle: 'पिकअप छूटा — स्टोर का निर्णय लंबित है',
    noShowDeadlineLabel: 'निर्णय समय-सीमा',
    noShowPendingNote:
      'भोजन मूल्य रिफंड करना है या नहीं, यह स्टोर तय करेगा। छूटे हुए पिकअप पर प्लेटफ़ॉर्म शुल्क रिफंड नहीं होता।',
    noShowForfeitedTitle: 'स्टोर ने भोजन का भुगतान रख लिया',
    noShowForfeitedDetail:
      'स्टोर ने इस ऑर्डर को अनसोल्ड चिह्नित किया। भोजन राशि स्टोर के पास रही और प्लेटफ़ॉर्म शुल्क रखा गया।',
    refundedLabel: 'रिफंड राशि',
    ofPaidLabel: 'कुल भुगतान',
    platformFeeRetained: 'प्लेटफ़ॉर्म शुल्क रखा गया',
    refundProcessingMessage:
      'आपका रिफंड कतार में है और स्वचालित रूप से जमा किया जाएगा।',
    lateCancelPendingTitle: 'देरी से रद्दीकरण — स्टोर का निर्णय लंबित है',
    collectedLabel: 'पिकअप पूर्ण',

    // Disputes
    reportProblem: 'समस्या दर्ज करें',
    disputeModalTitle: 'समस्या दर्ज करें',
    disputeDeadlineNotice: 'आप इस समय तक समस्या दर्ज कर सकते हैं:',
    disputeIssueType: 'समस्या का प्रकार',
    disputeDescriptionLabel: 'क्या हुआ, विस्तार से बताएं',
    disputeDescriptionPlaceholder:
      'समीक्षा में मदद के लिए विवरण लिखें (कम से कम 3 अक्षर)...',
    submitDispute: 'रिपोर्ट जमा करें',
    disputeSubmitted: 'समस्या रिपोर्ट दर्ज हो गई। हमारी टीम जल्द समीक्षा करेगी।',
    disputeExistingTitle: 'समस्या रिपोर्ट',
    disputeStatus_OPEN: 'समीक्षाधीन',
    disputeStatus_RESOLVED_CUSTOMER: 'आपके पक्ष में सुलझाया गया',
    disputeStatus_RESOLVED_MERCHANT: 'स्टोर के पक्ष में सुलझाया गया',
    disputeKind_I_WAS_THERE: 'मैं समय पर स्टोर पर मौजूद था',
    disputeKind_STORE_CLOSED: 'स्टोर बंद था',
    disputeKind_WRONG_FOOD: 'गलत या अधूरा भोजन',
    disputeKind_OTHER: 'अन्य समस्या',
    disputeResolutionLabel: 'निर्णय',

    // Simulator (DEV + simulated only)
    sandboxCheckoutTitle: 'सिमुलेटेड चेकआउट (केवल डेव)',
    sandboxOutcomeLabel: 'सैंडबॉक्स टेस्ट परिणाम',
    confirmSimulatedPayment: 'भुगतान सिमुलेट करें',
    simOutcomeSuccess: 'सफल — कुल भुगतान करें व QR जारी करें',
    simOutcomeFailure: 'विफल — स्टॉक वापस छोड़ें',
    simOutcomeDuplicate: 'डुप्लीकेट वेबहुक जांच',
    simOutcomeDelayed: 'समाप्ति के बाद भुगतान — स्वतः रिफंड',

    // Fallback Errors
    reserveFailedFallback: 'आरक्षण पूरा नहीं हो सका। स्टॉक बदल गया हो सकता है।',
    loadOrdersFailed: 'आरक्षण लोड करने में विफल',
    paymentInitFailed: 'भुगतान शुरू करने में विफल',
    cancelFailed: 'आरक्षण रद्द नहीं हो सका',
    otpSendFailed: 'OTP भेजा नहीं जा सका',
    otpVerifyFailed: 'OTP सत्यापन विफल रहा',
    disputeSubmitFailed: 'रिपोर्ट जमा नहीं हो सकी',
  },
} as const;

export type TranslationKey = keyof (typeof TRANSLATIONS)['en'];

export function t(locale: SupportedLocale, key: TranslationKey): string {
  return TRANSLATIONS[locale]?.[key] ?? TRANSLATIONS.en[key];
}

export function translateDisputeKind(locale: SupportedLocale, kind: DisputeKind): string {
  const key = `disputeKind_${kind}` as TranslationKey;
  return TRANSLATIONS[locale]?.[key] ?? TRANSLATIONS.en[key] ?? kind;
}
