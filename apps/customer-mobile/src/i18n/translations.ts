import { DisputeKind, SupportedLocale } from '@dezzlr/shared';

export const TRANSLATIONS: Record<SupportedLocale, Record<string, string>> = {
  en: {
    discover: 'Discover',
    reservations: 'Reservations',
    inbox: 'Inbox',
    account: 'Account',
    pickupNear: 'Pickup near',
    useGps: 'Use GPS',
    searchPlaceholder: 'Search bread, meals, sweets...',
    allCategories: 'All',
    close: 'Close',
    cancel: 'Cancel',

    // Prepay Pricing
    paymentBreakdown: 'Payment Breakdown',
    foodPrice: 'Food price',
    platformFee: 'Platform fee',
    platformFeeTax: 'Platform fee tax',
    totalToPayNow: 'Total to pay now',
    totalPaid: 'Total paid',
    amountPaid: 'Amount paid',
    orderTotal: 'Order total',
    notChargedLabel: 'Not charged',
    validForThisOrderOnly: 'Valid for this order only',
    prepaidOnlineSummary: 'Prepaid online — nothing is paid at the counter',
    prepaidFeedTag: 'Prepay online',
    foodShort: 'Food',
    feeShort: 'Fee',

    // Policy Notice
    policyLine1: 'Missed pickup: the store decides whether to refund the food price.',
    policyLine2: 'The platform fee is never refunded for missed pickups.',
    viewFullPolicy: 'View full cancellation & no-show policy',
    fullPolicyTitle: 'Cancellation & No-Show Policy',
    cancellationPolicyHeading: 'Cancellation Policy',
    noShowPolicyHeading: 'Missed Pickup (No-Show) Policy',
    grievanceHeading: 'Grievance Officer',

    // Reserve & Checkout
    reserveNow: 'Reserve & Pay Now',
    lockingInventory: 'Locking Inventory...',
    payNowButton: 'Pay Now',
    retryPaymentButton: 'Retry Payment',
    processingPayment: 'Opening Checkout...',
    checkingPaymentStatus: 'Checking payment status...',
    paymentNotCompletedUntil: 'Payment not completed, you can retry until',
    paymentConfirmedMessage: 'Payment confirmed! Your pickup QR ticket is ready.',
    holdExpiredMessage: 'Reservation hold expired before payment was completed.',
    cancelHold: 'Cancel Reservation',

    // Confirmed QR Ticket
    pickupTicket: 'Single-Use Pickup Ticket',
    backupCode: 'Backup Pickup Code',
    pickupWindowEndsIn: 'Pickup window ends in',
    pickupWindowEnded: 'Pickup window ended',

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

    // Money & Status Explanations
    noShowPendingTitle: 'Missed pickup — store decision pending',
    noShowDeadlineLabel: 'Store decision deadline',
    noShowPendingNote:
      'The store decides whether to refund your food price. Platform fee is not refunded for missed pickups.',
    lateCancelPendingTitle: 'Late cancellation — store decision pending',
    noShowForfeitedTitle: 'Store kept the food payment',
    noShowForfeitedDetail:
      'The store marked this order unsold. Food payment was kept by the store and the platform fee was retained.',
    refundedLabel: 'Refunded',
    ofPaidLabel: 'of',
    platformFeeRetained: 'Platform fee retained',
    refundProcessingMessage:
      'Your refund is queued and will be credited automatically.',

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

    // Phone Verification Gate
    phoneVerification: 'Phone Verification',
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

    // Account & Deletion
    foodSafety: 'Food Safety & Allergens',
    collectionInstructions: 'Collection Instructions',
    signIn: 'Sign In',
    register: 'Create Account',
    signOut: 'Sign Out',
    deleteMyAccount: 'Delete my account',
    deletingAccount: 'Deleting account...',
    deleteAccountConfirmTitle: 'Delete your account?',
    deleteAccountConfirmBody:
      'Your profile and phone details will be permanently anonymised and you will be signed out. Past order records are retained for accounting.',
    deleteAccountConfirmAction: 'Delete Account',
    deleteAccountSuccessTitle: 'Account Deleted',
    deleteAccountSuccessBody:
      'Your account has been anonymised and all active sessions have been signed out.',
    deleteAccountBlockedTitle: 'Cannot Delete Account Yet',
    deleteAccountBlocked409:
      'You still have an active unpaid hold, confirmed pickup, pending no-show decision, or open dispute. Please complete or resolve those orders first.',
    language: 'Language',

    // Navigation
    navTonight: 'Tonight',
    navOrders: 'Orders',
    navImpact: 'Impact',
    navHelp: 'Help',
    navYou: 'You',

    // Diet & Itemized Bakery Classification
    dietAll: 'Everything',
    dietVeg: 'Veg (Eggless)',
    dietEgg: 'Contains Egg',
    dietNonVeg: 'Non-Veg',
    dietVegShort: 'Veg',
    dietEggShort: 'Egg',
    dietNonVegShort: 'Non-Veg',
    dietPrefLabel: 'Diet',
    dietPrefHelper:
      'Non-negotiable for bakery & meal clarity. Choose what shows first in Tonight.',
    dietPref_ALL: 'Everything',
    dietPref_VEG: 'Pure Veg (Eggless)',
    dietPref_EGG: 'Veg + Egg',
    dietPref_NON_VEG: 'Non-Veg & All',

    // Slots & Listing Details
    pickupSlotLabel: 'Pickup slot',
    collectPrefix: 'Collect',
    todayLabel: 'Today',
    tomorrowLabel: 'Tomorrow',
    whatYouGetLabel: 'What is included',
    worthLabel: 'worth',
    goneTonightLabel: 'gone tonight',
    leftLabel: 'left',
    lastOneLabel: 'Last one',
    mapViewLabel: 'Map',
    listViewLabel: 'List',
    favouritesHeading: 'Your usuals',
    allNearbyHeading: 'Tonight near you',

    // Orders Tabs & 3-Step Guide
    activeTab: 'Active',
    pastTab: 'Past',
    noOrdersYet:
      'Book an exact bakery or food item from tonight’s counters and it appears here with its pickup slot and code.',
    noActiveOrders: 'No active orders right now',
    noPastOrders: 'No past orders yet',
    seeTonightsItems: "See tonight's items",
    howPickupWorks: 'How pickup works',
    step1Title: 'Reserve & pay online',
    step1Body:
      'Exact bakery or food items at 40–60% off — food price + platform fee paid upfront.',
    step2Title: 'Check your pickup slot',
    step2Body: 'Your single-use QR ticket and 6-character code stay ready in Orders.',
    step3Title: 'Show code & collect',
    step3Body:
      'Present your QR or pickup code at the store counter. Nothing extra to pay there.',

    // Profile & Invite (Inside You)
    inviteCardTitle: 'Invite a friend',
    inviteCardSubtitle: 'Share your invite code so friends can join Dezzlr.',
    redeemInviteTitle: 'Did a friend invite you?',
    redeemInviteSubtitle: 'Add their invite code before your first order',
    applyInviteCode: 'Apply code',
    nameAndEmailTitle: 'Name and email',
    nameAndEmailSubtitle: 'Used on your pickup ticket and invoices',
    emailVerificationTitle: 'Email Verification',
    verifyEmailPromptTitle: 'Verify your email to secure your account',
    verifyEmailPromptSubtitle:
      'Confirm your email via 6-digit OTP to unlock Email OTP password changes and security alerts.',
    verifyLater: 'Verify later',
    passwordSecurityTitle: 'Password & security',
    passwordSecuritySubtitleSet: 'Update via old password, OTP, or Google',
    passwordSecuritySubtitleUnset: 'Set a password for email sign-in',
    forgotPasswordLink: 'Forgot password?',
    forgotPasswordTitle: 'Recover password',
    forgotPasswordSubtitle: 'Verify your identity to set a new password.',
    cityAndAreaTitle: 'City and area',
    notificationsTitle: 'Notifications',
    notificationsOnSubtitle: 'Order updates and alerts from your usuals',
    notificationsOffSubtitle: 'Alerts turned off in your profile',
    yourUsualsTitle: 'Your usuals',
    yourUsualsSubtitle: 'Tap the bell on a counter to hear when it lists',
    termsPrivacyRefunds: 'Terms, privacy, refunds',
    settingsTitle: 'Settings',
    settingsSubtitle: 'Language, phone OTP, and your account',

    // Discovery & Location
    noDeals: 'No active surplus offers found in this radius.',
    offlineRetry: 'Unable to reach Dezzlr API. Check your connection and tap retry.',
    retry: 'Retry',
    locationDeniedFallback:
      'Location permission denied — pick a Lakhimpur locality preset below.',
    locationReadFallback:
      'Unable to read GPS — pick a Lakhimpur locality preset below.',
  },
  hi: {
    navTonight: 'आज रात',
    navOrders: 'ऑर्डर',
    navImpact: 'प्रभाव',
    navHelp: 'सहायता',
    navYou: 'आप',
    dietAll: 'सभी',
    dietVeg: 'शाकाहारी (बिना अंडे)',
    dietEgg: 'अंडा युक्त',
    dietNonVeg: 'मांसाहारी',
    dietVegShort: 'वेज',
    dietEggShort: 'अंडा',
    dietNonVegShort: 'नॉन-वेज',
    dietPrefLabel: 'आहार पसंद',
    dietPref_ALL: 'सभी',
    dietPref_VEG: 'शुद्ध शाकाहारी (एगलेस)',
    dietPref_EGG: 'वेज + अंडा',
    dietPref_NON_VEG: 'नॉन-वेज व सभी',
    pickupSlotLabel: 'पिकअप समय',
    collectPrefix: 'संग्रह करें',
    todayLabel: 'आज',
    tomorrowLabel: 'कल',
    whatYouGetLabel: 'पैकेज में क्या मिलेगा',
    activeTab: 'सक्रिय',
    pastTab: 'पिछले',
    seeTonightsItems: 'आज के आइटम देखें',
    inviteCardTitle: 'मित्र को आमंत्रित करें',
    redeemInviteTitle: 'क्या किसी मित्र ने आमंत्रित किया?',
    nameAndEmailTitle: 'नाम और ईमेल',
    emailVerificationTitle: 'ईमेल सत्यापन',
    verifyEmailPromptTitle: 'खाता सुरक्षित करने के लिए ईमेल सत्यापित करें',
    verifyEmailPromptSubtitle:
      'सुरक्षा अलर्ट और ईमेल OTP पासवर्ड बदलाव के लिए 6-अंकीय OTP सत्यापित करें।',
    verifyLater: 'बाद में',
    passwordSecurityTitle: 'पासवर्ड और सुरक्षा',
    forgotPasswordLink: 'पासवर्ड भूल गए?',
    forgotPasswordTitle: 'पासवर्ड रीसेट करें',
    forgotPasswordSubtitle: 'नया पासवर्ड बनाने के लिए अपनी पहचान सत्यापित करें।',
    cityAndAreaTitle: 'शहर और क्षेत्र',
    notificationsTitle: 'सूचनाएं',
    yourUsualsTitle: 'आपके पसंदीदा',
    termsPrivacyRefunds: 'नियम, गोपनीयता, रिफंड',
    settingsTitle: 'सेटिंग्स',
    discover: 'खोजें',
    reservations: 'बुकिंग',
    inbox: 'सूचनाएं',
    account: 'खाता',
    pickupNear: 'पिकअप क्षेत्र',
    useGps: 'जीपीएस उपयोग करें',
    searchPlaceholder: 'रोटी, भोजन, मिठाई खोजें...',
    allCategories: 'सभी',
    close: 'बंद करें',
    cancel: 'रद्द करें',

    // Prepay Pricing
    paymentBreakdown: 'भुगतान विवरण',
    foodPrice: 'भोजन मूल्य',
    platformFee: 'प्लेटफ़ॉर्म शुल्क',
    platformFeeTax: 'प्लेटफ़ॉर्म शुल्क कर',
    totalToPayNow: 'अभी कुल भुगतान',
    totalPaid: 'कुल भुगतान किया गया',
    amountPaid: 'भुगतान की गई राशि',
    orderTotal: 'ऑर्डर कुल',
    notChargedLabel: 'कोई शुल्क नहीं लगा',
    validForThisOrderOnly: 'केवल इसी ऑर्डर के लिए मान्य',
    prepaidOnlineSummary: 'ऑनलाइन भुगतान पूर्ण — काउंटर पर कुछ नहीं देना है',
    prepaidFeedTag: 'ऑनलाइन भुगतान',
    foodShort: 'भोजन',
    feeShort: 'शुल्क',

    // Policy Notice
    policyLine1: 'पिकअप छूटने पर: भोजन मूल्य रिफंड करना है या नहीं, यह स्टोर तय करेगा।',
    policyLine2: 'छूटे हुए पिकअप पर प्लेटफ़ॉर्म शुल्क कभी रिफंड नहीं किया जाता।',
    viewFullPolicy: 'पूरी रद्दीकरण और नो-शो नीति देखें',
    fullPolicyTitle: 'रद्दीकरण और नो-शो नीति',
    cancellationPolicyHeading: 'रद्दीकरण नीति',
    noShowPolicyHeading: 'छूटा हुआ पिकअप (नो-शो) नीति',
    grievanceHeading: 'शिकायत अधिकारी',

    // Reserve & Checkout
    reserveNow: 'आरक्षित करें और भुगतान करें',
    lockingInventory: 'इन्वेंटरी लॉक हो रही है...',
    payNowButton: 'अभी भुगतान करें',
    retryPaymentButton: 'भुगतान फिर से करें',
    processingPayment: 'चेकआउट खुल रहा है...',
    checkingPaymentStatus: 'भुगतान स्थिति की जांच हो रही है...',
    paymentNotCompletedUntil: 'भुगतान पूरा नहीं हुआ, आप इस समय तक फिर प्रयास कर सकते हैं:',
    paymentConfirmedMessage: 'भुगतान की पुष्टि हो गई! आपका पिकअप QR टिकट तैयार है।',
    holdExpiredMessage: 'भुगतान पूरा होने से पहले आरक्षण होल्ड समाप्त हो गया।',
    cancelHold: 'बुकिंग रद्द करें',

    // Confirmed QR Ticket
    pickupTicket: 'पिकअप क्यूआर टिकट',
    backupCode: 'बैकअप पिकअप कोड',
    pickupWindowEndsIn: 'पिकअप विंडो समाप्त होने में',
    pickupWindowEnded: 'पिकअप विंडो समाप्त हो गई',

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

    // Money & Status Explanations
    noShowPendingTitle: 'पिकअप छूटा — स्टोर का निर्णय लंबित है',
    noShowDeadlineLabel: 'निर्णय समय-सीमा',
    noShowPendingNote:
      'भोजन मूल्य रिफंड करना है या नहीं, यह स्टोर तय करेगा। छूटे हुए पिकअप पर प्लेटफ़ॉर्म शुल्क रिफंड नहीं होता।',
    lateCancelPendingTitle: 'देरी से रद्दीकरण — स्टोर का निर्णय लंबित है',
    noShowForfeitedTitle: 'स्टोर ने भोजन का भुगतान रख लिया',
    noShowForfeitedDetail:
      'स्टोर ने इस ऑर्डर को अनसोल्ड चिह्नित किया। भोजन राशि स्टोर के पास रही और प्लेटफ़ॉर्म शुल्क रखा गया।',
    refundedLabel: 'रिफंड राशि',
    ofPaidLabel: 'कुल भुगतान',
    platformFeeRetained: 'प्लेटफ़ॉर्म शुल्क रखा गया',
    refundProcessingMessage:
      'आपका रिफंड कतार में है और स्वचालित रूप से जमा किया जाएगा।',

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

    // Phone Verification Gate
    phoneVerification: 'फ़ोन सत्यापन',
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

    // Account & Deletion
    foodSafety: 'खाद्य सुरक्षा और एलर्जी जानकारी',
    collectionInstructions: 'पिकअप निर्देश',
    signIn: 'लॉग इन करें',
    register: 'नया खाता बनाएं',
    signOut: 'लॉग आउट',
    deleteMyAccount: 'मेरा खाता हटाएं',
    deletingAccount: 'खाता हटाया जा रहा है...',
    deleteAccountConfirmTitle: 'अपना खाता हटाएं?',
    deleteAccountConfirmBody:
      'आपकी प्रोफ़ाइल और फ़ोन विवरण स्थायी रूप से गुमनाम कर दिए जाएंगे और आप साइन आउट हो जाएंगे। लेखांकन के लिए पिछले ऑर्डर रिकॉर्ड सुरक्षित रहेंगे।',
    deleteAccountConfirmAction: 'खाता हटाएं',
    deleteAccountSuccessTitle: 'खाता हटाया गया',
    deleteAccountSuccessBody:
      'आपका खाता गुमनाम कर दिया गया है और सभी सत्र समाप्त हो गए हैं।',
    deleteAccountBlockedTitle: 'खाता अभी नहीं हटाया जा सकता',
    deleteAccountBlocked409:
      'आपके पास अभी भी कोई सक्रिय होल्ड, पुष्ट पिकअप, लंबित नो-शो निर्णय या खुला विवाद है। कृपया पहले उन्हें पूरा या हल करें।',
    language: 'भाषा',

    // Discovery & Location
    noDeals: 'इस क्षेत्र में अभी कोई सरप्लस ऑफ़र उपलब्ध नहीं है।',
    offlineRetry: 'सर्वर से संपर्क नहीं हो पा रहा है। पुनः प्रयास करें।',
    retry: 'पुनः प्रयास करें',
    locationDeniedFallback:
      'लोकेशन अनुमति अस्वीकृत — नीचे दिए गए लखीमपुर क्षेत्र चुनें।',
    locationReadFallback:
      'GPS पढ़ने में असमर्थ — नीचे दिए गए लखीमपुर क्षेत्र चुनें।',
  },
};

export function t(locale: SupportedLocale, key: string): string {
  return TRANSLATIONS[locale]?.[key] ?? TRANSLATIONS.en[key] ?? key;
}

export function translateDisputeKind(
  locale: SupportedLocale,
  kind: DisputeKind,
): string {
  return t(locale, `disputeKind_${kind}`);
}
