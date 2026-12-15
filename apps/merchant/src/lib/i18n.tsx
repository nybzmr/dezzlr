import React, { createContext, useContext, useState } from 'react';

export type MerchantLocale = 'en' | 'hi';

const STORAGE_KEY = 'dezzlr_merchant_locale';

function readInitialLocale(): MerchantLocale {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

export const MERCHANT_TRANSLATIONS = {
  en: {
    // Nav & Shell
    portalSubtitle: 'Partner Operations Portal',
    navGroupOperations: 'Operations',
    navGroupFinance: 'Finance',
    navGroupStore: 'Store Management',
    navOverview: 'Overview',
    navListings: 'Listings',
    navScan: 'Orders & Pickup',
    navNoShows: 'Missed Pickups',
    navPayouts: 'Payouts',
    navStoreProfile: 'Store Profile & Locations',
    navKyc: 'KYC & FSSAI',
    navStaff: 'Staff Management',
    navSecurity: 'Account Security',
    navStore: 'Store, KYC & Staff',
    logout: 'Sign out',
    langToggle: 'हिन्दी',
    keepTabOpenBanner: 'Live order monitoring active during pickup hours',
    readyOrdersPill: 'Awaiting pickup',
    enableNotificationsBtn: 'Enable alerts',
    notificationsEnabledBadge: 'Alerts active',
    newOrderToastPrefix: 'New confirmed order:',
    verificationStatusPrefix: 'Store Verification Status:',
    verificationStatusBody:
      'Complete your FSSAI licence and verification documents under KYC & FSSAI so customers can discover and reserve from your store.',
    accessRestrictedTitle: 'Access Restricted',
    accessRestrictedBody:
      'Only store owners and managers can access missed-pickup decisions, payouts, and store administration.',

    // Scanner & Handover
    scannerTitle: 'Prepaid Pickup Verification & Handover',
    scannerSubtitle:
      'Step 1: Inspect customer QR or 6-digit pickup code. Step 2: Check items & allergens and confirm handover (already paid online).',
    startWebcam: 'Start Webcam Scan',
    stopCamera: 'Stop Camera',
    uploadQrImage: 'Upload QR Image',
    qrPlaceholder:
      'Paste signed QR token (DZ1....) or 6-character pickup code (e.g. A7K9M2)',
    inspectQr: 'Inspect QR',
    prepaidHandoverBadge: 'Prepaid online — do not collect money',
    customerFirstNameLabel: 'Customer',
    itemsAndAllergens: 'Items & Allergens',
    allergensPrefix: 'Allergens',
    storagePrefix: 'Storage',
    prepaidHandOverBtn: 'Prepaid. Hand over',
    recordingHandover: 'Confirming handover...',
    cancel: 'Cancel',
    collectedTitle: 'Collected',
    collectedPrepaidNote: 'Prepaid online — food value credited to your payouts ledger.',
    storeBookingsTitle: 'Store Bookings',
    allStatuses: 'All Statuses',
    refresh: 'Refresh',
    colOrder: 'Order',
    colCustomer: 'Customer',
    colItems: 'Items',
    colFoodPrice: 'Food Price',
    colPlatformFee: 'Platform Fee',
    colTotalPaid: 'Total Paid',
    colStatus: 'Status',
    colActions: 'Actions',
    unsafeStop: 'Unsafe Stop',

    // Overview Analytics
    prepaidSalesTitle: 'Prepaid Sales',
    collectedSubLabel: 'Collected',
    awaitingPickupSubLabel: 'Awaiting pickup',
    noShowForfeitsTitle: 'No-Show Forfeits',
    forfeitedOrdersSubLabel: 'forfeited orders',
    pendingDecisionSubLabel: 'pending decision',
    refundsTitle: 'Refunds',
    refundedOrdersSubLabel: 'refunded orders',
    platformFeesTitle: 'Platform Fees',
    platformFeesNote: 'Paid by customers online',
    liveInventoryTitle: 'Live Inventory',
    availableSubLabel: 'available',
    activeListingsSubLabel: 'active listings',
    heldSubLabel: 'held',
    sustainabilityTitle: 'Sustainability Impact',
    kgSavedLabel: 'kg saved',
    co2AvoidedLabel: 'kg CO₂e avoided',
    unitsLabel: 'units',
    prepayModelBanner:
      'Prepay & Payouts Model: Customers pay food price + platform fee online when reserving. Your store receives the food portion via scheduled bank/UPI payouts after collection or forfeited no-show hold.',
    listingsPerformanceTitle: 'Listings Performance',
    colProduct: 'Product',
    colCategory: 'Category',
    colFoodPriceShort: 'Food Price',
    colAvailResColl: 'Avail / Res / Coll',

    // No-Shows Page
    noShowsTitle: 'Missed Pickup (No-Show) Decisions',
    noShowsSubtitle:
      'Decide within the deadline whether missed-pickup stock was resold or remained unsold.',
    pendingTab: 'Pending',
    decidedTab: 'Decided',
    noPendingNoShows: 'No pending missed-pickup decisions right now.',
    noDecidedNoShows: 'No decided no-show history yet.',
    amountChargedLabel: 'Amount charged',
    foodPortionLabel: 'Food portion',
    platformFeeLabel: 'Platform fee',
    refundedAmountLabel: 'Refunded',
    deadlineLabel: 'Decision deadline',
    deadlinePassed: 'Deadline passed — auto-outcome pending',
    resoldBtn: 'I sold this elsewhere (refund customer food price)',
    unsoldBtn: 'I could not sell it (I keep the payment)',
    confirmDecisionTitle: 'Confirm Missed-Pickup Decision',
    resoldMoneySummary:
      'Customer is refunded {food} (food portion). Platform keeps {fee} (platform fee). Store receives ₹0.',
    unsoldMoneySummary:
      'Store keeps {food} (food portion, paid after hold). Platform keeps {fee} (platform fee). Customer receives ₹0.',
    optionalNotePlaceholder: 'Optional note (e.g. resold at counter / unsold after close)',
    confirmDecisionBtn: 'Confirm Decision',
    submitting: 'Submitting...',
    decisionSavedMsg: 'Decision recorded successfully.',
    decidedAtLabel: 'Decided',

    // Payouts Page
    payoutsTitle: 'Payouts & Settlement Account',
    payoutsSubtitle:
      'Configure your verified UPI or bank payout destination and track order payouts.',
    payoutAccountHeading: 'Payout Destination Account',
    statusVerified: 'Verified',
    statusPendingVerify: 'Pending Admin Verification',
    statusNotConfigured: 'Not Configured',
    verifiedAtPrefix: 'Verified on',
    managerReadOnlyNotice:
      'Only the store owner can add or change the payout bank/UPI account.',
    methodUpi: 'UPI ID',
    methodBank: 'Bank Account + IFSC',
    holderNameLabel: 'Account Holder Name',
    upiPlaceholder: 'merchant@upi',
    bankNumberLabel: 'Bank Account Number',
    bankIfscLabel: 'IFSC Code',
    currentAccountLabel: 'Current configured destination',
    savePayoutAccountBtn: 'Save Payout Account',
    saving: 'Saving...',
    payoutAccountSavedMsg:
      'Payout account saved. Admin verification is required if destination details changed.',
    totalOnHold: 'On Hold',
    totalEligible: 'Eligible',
    totalInTransit: 'In Transit',
    totalPaid: 'Paid',
    heldInDisputeNote: 'Frozen in dispute',
    payoutLinesHeading: 'Per-Order Payout Lines',
    noPayoutLines: 'No payout lines yet. Completed and forfeited orders appear here.',
    colKind: 'Kind',
    colOutcome: 'Outcome',
    colAmount: 'Amount',
    colEligibleAt: 'Eligible At',
    colUtrPaid: 'UTR / Paid',

    // Settings Alerts
    alertsSectionTitle: 'Live Order Sound & Browser Alerts',
    alertsSectionBody:
      'While the dashboard is open, Dezzlr checks every 20 seconds for new confirmed orders and plays an audio chime plus browser notification.',
    testAlertBtn: 'Test alert',
    testAlertFiredMsg: 'Test alert sound & notification triggered.',
    prepayPayoutNotice:
      'Prepay & Payouts: Customers pay the full food price + platform fee online. Manage your bank/UPI account and payout schedule on the Payouts page.',
  },
  hi: {
    // Nav & Shell
    portalSubtitle: 'पार्टनर संचालन पोर्टल',
    navGroupOperations: 'संचालन',
    navGroupFinance: 'वित्त',
    navGroupStore: 'स्टोर प्रबंधन',
    navOverview: 'सारांश',
    navListings: 'लिस्टिंग',
    navScan: 'ऑर्डर व पिकअप',
    navNoShows: 'छूटे पिकअप',
    navPayouts: 'पेआउट',
    navStoreProfile: 'स्टोर प्रोफ़ाइल व स्थान',
    navKyc: 'KYC व FSSAI',
    navStaff: 'स्टाफ प्रबंधन',
    navSecurity: 'खाता सुरक्षा',
    navStore: 'स्टोर, KYC व स्टाफ',
    logout: 'साइन आउट',
    langToggle: 'English',
    keepTabOpenBanner: 'पिकअप के समय यह टैब खुला रखें',
    readyOrdersPill: 'पिकअप के लिए तैयार',
    enableNotificationsBtn: 'ब्राउज़र अलर्ट चालू करें',
    notificationsEnabledBadge: 'अलर्ट चालू',
    newOrderToastPrefix: 'नया प्रीपेड ऑर्डर तैयार:',
    verificationStatusPrefix: 'खाता सत्यापन स्थिति:',
    verificationStatusBody:
      'स्टोर, KYC व स्टाफ में अपना FSSAI प्रमाणपत्र और पहचान पत्र अपलोड करें। लिस्टिंग लाइव करने के लिए एडमिन सत्यापन आवश्यक है।',
    accessRestrictedTitle: 'पहुंच सीमित',
    accessRestrictedBody:
      'केवल स्टोर मालिक और मैनेजर ही नो-शो निर्णय और पेआउट देख सकते हैं।',

    // Scanner & Handover
    scannerTitle: 'प्रीपेड पिकअप सत्यापन व हैंडओवर',
    scannerSubtitle:
      'चरण 1: ग्राहक का QR या 6-अंकीय पिकअप कोड जांचें। चरण 2: आइटम व एलर्जी जांचकर भोजन सौंपें (ऑनलाइन भुगतान पूर्ण)।',
    startWebcam: 'कैमरा स्कैन शुरू करें',
    stopCamera: 'कैमरा बंद करें',
    uploadQrImage: 'QR छवि अपलोड करें',
    qrPlaceholder:
      'QR टोकन (DZ1....) या 6-अंकीय पिकअप कोड (जैसे A7K9M2) दर्ज करें',
    inspectQr: 'QR जांचें',
    prepaidHandoverBadge: 'ऑनलाइन भुगतान पूर्ण — काउंटर पर पैसे न लें',
    customerFirstNameLabel: 'ग्राहक',
    itemsAndAllergens: 'आइटम और एलर्जी जानकारी',
    allergensPrefix: 'एलर्जी',
    storagePrefix: 'भंडारण',
    prepaidHandOverBtn: 'प्रीपेड। भोजन सौंपें',
    recordingHandover: 'पुष्टि हो रही है...',
    cancel: 'रद्द करें',
    collectedTitle: 'हैंडओवर पूर्ण',
    collectedPrepaidNote: 'ऑनलाइन प्रीपेड — भोजन राशि आपके पेआउट लेजर में जोड़ी गई।',
    storeBookingsTitle: 'स्टोर बुकिंग',
    allStatuses: 'सभी स्थितियां',
    refresh: 'रीफ़्रेश',
    colOrder: 'ऑर्डर',
    colCustomer: 'ग्राहक',
    colItems: 'आइटम',
    colFoodPrice: 'भोजन मूल्य',
    colPlatformFee: 'प्लेटफ़ॉर्म शुल्क',
    colTotalPaid: 'कुल भुगतान',
    colStatus: 'स्थिति',
    colActions: 'कार्रवाई',
    unsafeStop: 'असुरक्षित रोक',

    // Overview Analytics
    prepaidSalesTitle: 'प्रीपेड बिक्री',
    collectedSubLabel: 'सौंपे गए',
    awaitingPickupSubLabel: 'पिकअप प्रतीक्षारत',
    noShowForfeitsTitle: 'नो-शो ज़ब्त राशि',
    forfeitedOrdersSubLabel: 'ज़ब्त ऑर्डर',
    pendingDecisionSubLabel: 'लंबित निर्णय',
    refundsTitle: 'रिफंड',
    refundedOrdersSubLabel: 'रिफंड ऑर्डर',
    platformFeesTitle: 'प्लेटफ़ॉर्म शुल्क',
    platformFeesNote: 'ग्राहकों द्वारा ऑनलाइन भुगतान',
    liveInventoryTitle: 'लाइव इन्वेंटरी',
    availableSubLabel: 'उपलब्ध',
    activeListingsSubLabel: 'सक्रिय लिस्टिंग',
    heldSubLabel: 'होल्ड पर',
    sustainabilityTitle: 'पर्यावरण प्रभाव',
    kgSavedLabel: 'किग्रा बचाया',
    co2AvoidedLabel: 'किग्रा CO₂e बचाया',
    unitsLabel: 'यूनिट',
    prepayModelBanner:
      'प्रीपे और पेआउट मॉडल: ग्राहक बुकिंग के समय भोजन मूल्य + प्लेटफ़ॉर्म शुल्क ऑनलाइन देते हैं। पिकअप या ज़ब्त नो-शो के बाद निर्धारित बैंक/UPI पेआउट से भोजन राशि स्टोर को मिलती है।',
    listingsPerformanceTitle: 'लिस्टिंग प्रदर्शन',
    colProduct: 'उत्पाद',
    colCategory: 'श्रेणी',
    colFoodPriceShort: 'भोजन मूल्य',
    colAvailResColl: 'उपलब्ध / होल्ड / पूर्ण',

    // No-Shows Page
    noShowsTitle: 'छूटे हुए पिकअप (नो-शो) निर्णय',
    noShowsSubtitle:
      'समय-सीमा के भीतर तय करें कि छूटा हुआ भोजन दोबारा बिका या बिना बिके रह गया।',
    pendingTab: 'लंबित',
    decidedTab: 'निर्णित',
    noPendingNoShows: 'अभी कोई लंबित नो-शो निर्णय नहीं है।',
    noDecidedNoShows: 'अभी कोई निर्णित नो-शो इतिहास नहीं है।',
    amountChargedLabel: 'कुल शुल्क लिया गया',
    foodPortionLabel: 'भोजन हिस्सा',
    platformFeeLabel: 'प्लेटफ़ॉर्म शुल्क',
    refundedAmountLabel: 'रिफंड राशि',
    deadlineLabel: 'निर्णय समय-सीमा',
    deadlinePassed: 'समय-सीमा समाप्त — स्वतः परिणाम प्रक्रियाधीन',
    resoldBtn: 'मैंने इसे कहीं और बेच दिया (ग्राहक को भोजन मूल्य रिफंड करें)',
    unsoldBtn: 'मैं इसे नहीं बेच सका (भुगतान मैं रखूंगा)',
    confirmDecisionTitle: 'नो-शो निर्णय की पुष्टि करें',
    resoldMoneySummary:
      'ग्राहक को {food} (भोजन हिस्सा) रिफंड होगा। प्लेटफ़ॉर्म {fee} (प्लेटफ़ॉर्म शुल्क) रखेगा। स्टोर को ₹0 मिलेंगे।',
    unsoldMoneySummary:
      'स्टोर {food} (भोजन हिस्सा, होल्ड अवधि के बाद देय) रखेगा। प्लेटफ़ॉर्म {fee} (प्लेटफ़ॉर्म शुल्क) रखेगा। ग्राहक को ₹0 मिलेंगे।',
    optionalNotePlaceholder: 'वैकल्पिक टिप्पणी (जैसे काउंटर पर बिका / बंद होने पर नहीं बिका)',
    confirmDecisionBtn: 'निर्णय की पुष्टि करें',
    submitting: 'जमा हो रहा है...',
    decisionSavedMsg: 'निर्णय सफलतापूर्वक दर्ज हो गया।',
    decidedAtLabel: 'निर्णित समय',

    // Payouts Page
    payoutsTitle: 'पेआउट व भुगतान खाता',
    payoutsSubtitle:
      'अपना सत्यापित UPI या बैंक खाता जोड़ें और ऑर्डर पेआउट ट्रैक करें।',
    payoutAccountHeading: 'पेआउट प्राप्ति खाता',
    statusVerified: 'सत्यापित',
    statusPendingVerify: 'एडमिन सत्यापन लंबित',
    statusNotConfigured: 'सेट नहीं किया गया',
    verifiedAtPrefix: 'सत्यापन तिथि',
    managerReadOnlyNotice:
      'केवल स्टोर मालिक ही पेआउट बैंक या UPI खाता जोड़ या बदल सकते हैं।',
    methodUpi: 'UPI आईडी',
    methodBank: 'बैंक खाता + IFSC',
    holderNameLabel: 'खाताधारक का नाम',
    upiPlaceholder: 'merchant@upi',
    bankNumberLabel: 'बैंक खाता संख्या',
    bankIfscLabel: 'IFSC कोड',
    currentAccountLabel: 'वर्तमान खाता विवरण',
    savePayoutAccountBtn: 'पेआउट खाता सहेजें',
    saving: 'सहेजा जा रहा है...',
    payoutAccountSavedMsg:
      'पेआउट खाता सहेजा गया। विवरण बदलने पर एडमिन सत्यापन आवश्यक होगा।',
    totalOnHold: 'होल्ड पर',
    totalEligible: 'पात्र (Eligible)',
    totalInTransit: 'प्रक्रियाधीन',
    totalPaid: 'भुगतान पूर्ण',
    heldInDisputeNote: 'विवाद में रुका हुआ',
    payoutLinesHeading: 'प्रति-ऑर्डर पेआउट विवरण',
    noPayoutLines: 'अभी कोई पेआउट पंक्ति नहीं है। पूर्ण व ज़ब्त ऑर्डर यहां दिखेंगे।',
    colKind: 'प्रकार',
    colOutcome: 'परिणाम',
    colAmount: 'राशि',
    colEligibleAt: 'पात्र तिथि',
    colUtrPaid: 'UTR / भुगतान तिथि',

    // Settings Alerts
    alertsSectionTitle: 'लाइव ऑर्डर ध्वनि व ब्राउज़र अलर्ट',
    alertsSectionBody:
      'डैशबोर्ड खुला रहने पर, डेज़्लर हर 20 सेकंड में नए पुष्ट ऑर्डर जांचता है और ध्वनि व ब्राउज़र सूचना देता है।',
    testAlertBtn: 'अलर्ट जांचें',
    testAlertFiredMsg: 'परीक्षण अलर्ट ध्वनि और सूचना चलाई गई।',
    prepayPayoutNotice:
      'प्रीपे और पेआउट: ग्राहक पूरा भोजन मूल्य + प्लेटफ़ॉर्म शुल्क ऑनलाइन देते हैं। अपना बैंक/UPI खाता और भुगतान स्थिति पेआउट पृष्ठ पर देखें।',
  },
} as const;

export type MerchantTranslationKey = keyof (typeof MERCHANT_TRANSLATIONS)['en'];

export function translate(
  locale: MerchantLocale,
  key: MerchantTranslationKey,
): string {
  return MERCHANT_TRANSLATIONS[locale]?.[key] ?? MERCHANT_TRANSLATIONS.en[key];
}

interface LocaleContextValue {
  locale: MerchantLocale;
  toggleLocale: () => void;
  t: (key: MerchantTranslationKey) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function MerchantLocaleProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [locale, setLocale] = useState<MerchantLocale>(readInitialLocale);

  const toggleLocale = () => {
    setLocale((prev) => {
      const next: MerchantLocale = prev === 'en' ? 'hi' : 'en';
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  return (
    <LocaleContext.Provider
      value={{
        locale,
        toggleLocale,
        t: (key) => translate(locale, key),
      }}
    >
      {children}
    </LocaleContext.Provider>
  );
}

export function useMerchantI18n() {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    throw new Error('useMerchantI18n must be used inside MerchantLocaleProvider');
  }
  return ctx;
}
