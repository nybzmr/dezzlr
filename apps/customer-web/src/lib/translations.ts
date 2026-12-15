import { DisputeKind, SupportedLocale } from '@dezzlr/shared';

export const TRANSLATIONS = {
  en: {
    // Common & Locale
    langToggleLabel: 'हिन्दी',
    close: 'Close',
    cancel: 'Cancel',
    submit: 'Submit',
    save: 'Save changes',
    saving: 'Saving...',
    submitting: 'Submitting...',
    loading: 'Loading...',

    // Navigation
    navTonight: 'Tonight',
    navOrders: 'Orders',
    navImpact: 'Impact',
    navHelp: 'Help',
    navYou: 'You',

    // Diet & Food Classification
    dietAll: 'Everything',
    dietVeg: 'Veg (Eggless)',
    dietEgg: 'Contains Egg',
    dietNonVeg: 'Non-Veg',
    dietVegShort: 'Veg',
    dietEggShort: 'Egg',
    dietNonVegShort: 'Non-Veg',
    dietPrefLabel: 'Diet',
    dietPrefHelper: 'Non-negotiable for bakery & meal clarity. Choose what shows first in Tonight.',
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
    itemsAvailableSuffix: 'items available',

    // Orders Tabs & Guide
    activeTab: 'Active',
    pastTab: 'Past',
    seeTonightsItems: "See tonight's items",
    howPickupWorks: 'How pickup works',
    step1Title: 'Reserve & pay online',
    step1Body: 'Exact bakery or food items at 40–60% off — food price + platform fee paid upfront.',
    step2Title: 'Check your pickup slot',
    step2Body: 'Your single-use QR ticket and 6-character code stay ready in Orders.',
    step3Title: 'Show code & collect',
    step3Body: 'Present your QR or pickup code at the store counter. Nothing extra to pay there.',

    // Profile & Invite (Inside You)
    inviteCardTitle: 'Invite a friend',
    inviteCardSubtitle: 'Share your personal invite code so friends can join Dezzlr.',
    redeemInviteTitle: 'Did a friend invite you?',
    redeemInviteSubtitle: 'Add their invite code before your first order',
    applyInviteCode: 'Apply code',
    nameAndEmailTitle: 'Name and email',
    nameAndEmailSubtitle: 'Used on your pickup ticket and invoices',
    emailVerificationTitle: 'Email OTP verification',
    verifyEmailPromptTitle: 'Verify your email to secure your account',
    verifyEmailPromptSubtitle:
      'Confirm your email via a 6-digit OTP so you can receive security alerts and use Email OTP for password changes.',
    verifyLater: 'Verify later',
    passwordSecurityTitle: 'Password & security',
    passwordSecuritySubtitleSet: 'Change via old password, OTP, or Google',
    passwordSecuritySubtitleUnset: 'Set a password so you can also sign in with email',
    forgotPasswordLink: 'Forgot password?',
    forgotPasswordTitle: 'Recover your password',
    forgotPasswordSubtitle:
      'Choose Email OTP, verified Phone OTP, or Google account verification to set a new password.',
    cityAndAreaTitle: 'City and area',
    notificationsTitle: 'Notifications',
    notificationsOnSubtitle: 'Order updates and alerts from your usuals',
    notificationsOffSubtitle: 'Alerts turned off in your profile',
    yourUsualsTitle: 'Your usuals',
    yourUsualsSubtitle: 'Tap the bell on a counter to hear when it lists',
    termsPrivacyRefunds: 'Terms, privacy, refunds',
    settingsTitle: 'Settings',
    settingsSubtitle: 'Language, phone verification, and your account',
    deleteMyAccount: 'Delete my account',
    deletingAccount: 'Deleting account...',
    signOut: 'Sign out',

    // Pricing Breakdown
    foodPrice: 'Food price',
    platformFee: 'Platform fee',
    platformFeeTax: 'Platform fee tax',
    totalToPayNow: 'Total to pay now',
    totalPaid: 'Total paid',
    amountPaid: 'Amount paid',
    orderTotal: 'Order total',
    paidOnlineLabel: 'Paid online',
    notChargedLabel: 'Not charged',
    validForThisOrderOnly: 'Valid for this order only',
    viewDetails: 'Details',
    hideDetails: 'Hide details',
    receiptAndBreakdown: 'Receipt & breakdown',
    paymentPolicyLink: 'Cancellation & missed-pickup policy',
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

    // Orders Page
    ordersPageTitle: 'Your Orders',
    refresh: 'Refresh',
    signInOrdersPrompt:
      'Sign in to view your active orders, pickup slots, order history, and QR pickup tickets.',
    signInRegister: 'Sign In / Register',
    noOrdersYet: 'No orders yet. Book an item from tonight’s counters and it shows up here with its slot and QR code.',
    noActiveOrders: 'No active orders right now',
    noPastOrders: 'No past orders yet',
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
    status_RESERVED: 'Payment pending',
    status_FEE_PENDING: 'Payment pending',
    status_PAYMENT_PENDING: 'Payment retry pending',
    status_CONFIRMED: 'Confirmed',
    status_COLLECTED: 'Collected',
    status_EXPIRED: 'Expired',
    status_CANCELLED: 'Cancelled by you',
    status_MERCHANT_CANCELLED: 'Cancelled by partner',
    status_FOOD_SAFETY_BLOCKED: 'Food safety stop',
    status_NO_SHOW: 'Missed pickup · Action needed',
    status_NO_SHOW_FORFEITED: 'Missed pickup · Forfeited',
    status_REFUND_REQUIRED: 'Refunding',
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

    // Instant Test Checkout
    sandboxCheckoutTitle: 'Test payment checkout',
    sandboxOutcomeLabel: 'Payment outcome',
    confirmSimulatedPayment: 'Confirm payment',
    simOutcomeSuccess: 'Success — Pay Total & Issue QR',
    simOutcomeFailure: 'Failure — Release Stock',
    simOutcomeDuplicate: 'Duplicate Webhook Verification',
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
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है...',
    submitting: 'जमा हो रहा है...',
    loading: 'लोड हो रहा है...',

    // Navigation
    navTonight: 'आज रात',
    navOrders: 'ऑर्डर',
    navImpact: 'प्रभाव',
    navHelp: 'सहायता',
    navYou: 'प्रोफ़ाइल',

    // Diet & Food Classification
    dietAll: 'सभी',
    dietVeg: 'शुद्ध शाकाहारी (बिना अंडे)',
    dietEgg: 'अंडा युक्त',
    dietNonVeg: 'मांसाहारी',
    dietVegShort: 'शाकाहारी',
    dietEggShort: 'अंडा युक्त',
    dietNonVegShort: 'मांसाहारी',
    dietPrefLabel: 'आहार पसंद',
    dietPrefHelper: 'बेकरी और भोजन के लिए अंडे की स्पष्ट जानकारी अनिवार्य है।',
    dietPref_ALL: 'सभी',
    dietPref_VEG: 'शुद्ध शाकाहारी (बिना अंडे)',
    dietPref_EGG: 'शाकाहारी + अंडा',
    dietPref_NON_VEG: 'मांसाहारी व सभी',

    // Slots & Listing Details
    pickupSlotLabel: 'पिकअप स्लॉट',
    collectPrefix: 'पिकअप समय',
    todayLabel: 'आज',
    tomorrowLabel: 'कल',
    whatYouGetLabel: 'इस आइटम में क्या है',
    worthLabel: 'मूल्य',
    goneTonightLabel: 'आज रात बिके',
    leftLabel: 'बचे',
    lastOneLabel: 'आखिरी एक',
    mapViewLabel: 'मानचित्र',
    listViewLabel: 'सूची',
    favouritesHeading: 'आपके पसंदीदा काउंटर',
    allNearbyHeading: 'आपके पास आज के आइटम',
    itemsAvailableSuffix: 'आइटम उपलब्ध',

    // Orders Tabs & Guide
    activeTab: 'सक्रिय',
    pastTab: 'पिछले',
    seeTonightsItems: 'आज के आइटम देखें',
    howPickupWorks: 'पिकअप कैसे काम करता है',
    step1Title: 'ऑनलाइन बुक और भुगतान करें',
    step1Body: 'सटीक बेकरी या भोजन आइटम 40–60% छूट पर — पूरा भुगतान ऑनलाइन।',
    step2Title: 'अपना पिकअप स्लॉट जांचें',
    step2Body: 'आपका QR टिकट और 6-अंकीय कोड ऑर्डर में तैयार रहता है।',
    step3Title: 'कोड दिखाएं और आइटम लें',
    step3Body: 'काउंटर पर QR या कोड दिखाएं। दुकान पर कोई अतिरिक्त भुगतान नहीं।',

    // Profile & Invite (Inside You)
    inviteCardTitle: 'दोस्त को आमंत्रित करें',
    inviteCardSubtitle: 'अपना आमंत्रण कोड साझा करें ताकि दोस्त भी जुड़ सकें।',
    redeemInviteTitle: 'क्या किसी दोस्त ने आमंत्रित किया?',
    redeemInviteSubtitle: 'पहले ऑर्डर से पहले उनका कोड जोड़ें',
    applyInviteCode: 'कोड लागू करें',
    nameAndEmailTitle: 'नाम और ईमेल',
    nameAndEmailSubtitle: 'आपके पिकअप कोड और रसीद के लिए',
    emailVerificationTitle: 'ईमेल OTP सत्यापन',
    verifyEmailPromptTitle: 'अपना खाता सुरक्षित करने के लिए ईमेल सत्यापित करें',
    verifyEmailPromptSubtitle:
      '6-अंकीय OTP से अपना ईमेल सत्यापित करें ताकि सुरक्षा अलर्ट और ईमेल OTP पासवर्ड बदलाव चालू हो सकें।',
    verifyLater: 'बाद में सत्यापित करें',
    passwordSecurityTitle: 'पासवर्ड और सुरक्षा',
    passwordSecuritySubtitleSet: 'पुराने पासवर्ड, OTP या Google से बदलें',
    passwordSecuritySubtitleUnset: 'ईमेल लॉगिन के लिए पासवर्ड सेट करें',
    forgotPasswordLink: 'पासवर्ड भूल गए?',
    forgotPasswordTitle: 'पासवर्ड रीसेट करें',
    forgotPasswordSubtitle:
      'नया पासवर्ड सेट करने के लिए ईमेल OTP, सत्यापित फ़ोन OTP, या Google खाता चुनें।',
    cityAndAreaTitle: 'शहर और क्षेत्र',
    notificationsTitle: 'सूचनाएं',
    notificationsOnSubtitle: 'पसंदीदा काउंटर और ऑर्डर अलर्ट चालू',
    notificationsOffSubtitle: 'अलर्ट बंद हैं',
    yourUsualsTitle: 'आपके पसंदीदा',
    yourUsualsSubtitle: 'नया आइटम आते ही जानने के लिए घंटी दबाएं',
    termsPrivacyRefunds: 'नियम, गोपनीयता और रिफंड',
    settingsTitle: 'सेटिंग्स',
    settingsSubtitle: 'भाषा, फ़ोन सत्यापन और आपका खाता',
    deleteMyAccount: 'मेरा खाता हटाएं',
    deletingAccount: 'खाता हटाया जा रहा है...',
    signOut: 'लॉग आउट',

    // Pricing Breakdown
    foodPrice: 'भोजन मूल्य',
    platformFee: 'प्लेटफ़ॉर्म शुल्क',
    platformFeeTax: 'प्लेटफ़ॉर्म शुल्क कर',
    totalToPayNow: 'अभी कुल भुगतान',
    totalPaid: 'कुल भुगतान किया गया',
    amountPaid: 'भुगतान की गई राशि',
    orderTotal: 'ऑर्डर कुल',
    paidOnlineLabel: 'ऑनलाइन भुगतान पूर्ण',
    notChargedLabel: 'कोई शुल्क नहीं लगा',
    validForThisOrderOnly: 'केवल इसी ऑर्डर के लिए मान्य',
    viewDetails: 'विवरण',
    hideDetails: 'विवरण छिपाएं',
    receiptAndBreakdown: 'रसीद और विवरण',
    paymentPolicyLink: 'रद्दीकरण व नो-शो नीति',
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

    // Orders Page
    ordersPageTitle: 'आपके ऑर्डर',
    refresh: 'रीफ़्रेश',
    signInOrdersPrompt:
      'सक्रिय ऑर्डर, पिकअप स्लॉट, ऑर्डर इतिहास और QR टिकट देखने के लिए साइन इन करें।',
    signInRegister: 'साइन इन / रजिस्टर',
    noOrdersYet: 'अभी कोई ऑर्डर नहीं है। आज के काउंटर से आइटम बुक करें और स्लॉट व QR यहां देखें।',
    noActiveOrders: 'अभी कोई सक्रिय ऑर्डर नहीं है',
    noPastOrders: 'अभी कोई पिछला ऑर्डर नहीं है',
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
    status_RESERVED: 'भुगतान लंबित',
    status_FEE_PENDING: 'भुगतान लंबित',
    status_PAYMENT_PENDING: 'पुनः भुगतान प्रतीक्षारत',
    status_CONFIRMED: 'पुष्ट',
    status_COLLECTED: 'पिकअप पूर्ण',
    status_EXPIRED: 'समय समाप्त',
    status_CANCELLED: 'ग्राहक द्वारा रद्द',
    status_MERCHANT_CANCELLED: 'पार्टनर द्वारा रद्द',
    status_FOOD_SAFETY_BLOCKED: 'सुरक्षा रोक',
    status_NO_SHOW: 'पिकअप छूटा · निर्णय लंबित',
    status_NO_SHOW_FORFEITED: 'पिकअप छूटा · ज़ब्त',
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

    // Instant Test Checkout
    sandboxCheckoutTitle: 'टेस्ट भुगतान चेकआउट',
    sandboxOutcomeLabel: 'भुगतान परिणाम',
    confirmSimulatedPayment: 'भुगतान की पुष्टि करें',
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
