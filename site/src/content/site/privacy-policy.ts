// The privacy policy, as counsel drafted it, with its blanks filled and its brackets settled (docs/open-points.md, item 188).
// Version 1.01 adds "Measuring our advertising" (docs/decisions/0288-attribution-and-conversions.md). Version 1.02 adds
// how Customer Care may read a message's tone, and be told of new messages on their phones. Version 1.03 adds "How the
// site and the app are used", measured with PostHog (docs/decisions/0365-posthog.md). Version 1.04 says "hair patch"
// (docs/decisions/0387-hair-patch.md). Version 1.05 says PostHog is told a client's name and number
// (docs/decisions/0390-a-clients-name-and-number-in-posthog.md).

import type { LegalPage } from "./legal.ts";

export const privacyPolicy: LegalPage = {
  publish: true,
  approved: true,
  title: "Privacy Policy",
  version: {
    number: "1.05",
    date: "13 December 2026",
  },
  intro: [
    "Welcome to Mane Man’s privacy policy (“Privacy Policy”).",
    "Mane Man Private Limited and its affiliates (collectively, “Mane Man”, “we” or “us”) are engaged in the business of fitting and servicing non-surgical hair patches for our customers at their homes or otherwise. This Privacy Policy outlines our practices in relation to the collection, storage, usage, processing, and disclosure of personal data that you have consented to share with us when you access, use, or otherwise interact with our website available at https://maneman.in and our app available at https://app.maneman.in (together, the “Platform”) or avail products or services that Mane Man offers you on or through the Platform (collectively, the “Services”).",
    "At Mane Man, we are committed to protecting your personal data and respecting your privacy. In order to provide you with access to the Services, we have to collect and otherwise process certain data about you. This Privacy Policy explains how we process and use personal data about you.",
    "Please note that unless specifically defined in this Privacy Policy, capitalised terms shall have the same meaning ascribed to them in our Terms and Conditions, available at https://maneman.in/terms (“Terms”). Please read this Privacy Policy in consonance with the Terms.",
    "By using the Services, you confirm that you have read and agree to be bound by this Privacy Policy and consent to the processing activities described under this Privacy Policy.",
    "Please refer to Section 1 to understand how the terms of this Privacy Policy apply to you.",
  ],
  sections: [
    {
      heading: "Background and key information",
      blocks: [
        {
          lead: "How this Privacy Policy applies:",
          text: "This Privacy Policy applies to individuals who access or use the Services. For the avoidance of doubt, references to “you” across this Privacy Policy are to an end user that uses the Platform. By using the Platform, you consent to the collection, storage, usage, and disclosure of your personal data, as described in and collected by us in accordance with this Privacy Policy.",
        },
        {
          lead: "Review and Updates:",
          text: "We regularly review and update our Privacy Policy, and we request you to regularly review this Privacy Policy. It is important that the personal data we hold about you is accurate and current. Please let us know if your personal data changes during your relationship with us. We encourage you to periodically review this Privacy Policy for the latest information on our privacy practices.",
        },
        {
          lead: "Third-Party Services:",
          text: "The Platform may include links to third-party websites, plug-ins, services, and applications (“Third-Party Services”). Clicking on those links or enabling those connections may allow third parties to collect or share data about you. We neither control nor endorse these Third-Party Services and are not responsible for their privacy statements. When you leave the Platform or access third-party links through the Platform, we encourage you to read the privacy policy of such third-party service providers.",
        },
      ],
    },
    {
      heading: "What personal data do we collect?",
      blocks: [
        {
          text: "We collect different types of personal data about you. This includes, but is not limited to:",
          items: [
            {
              text: "Contact Data, such as your mailing or home address, location, email addresses, and mobile numbers.",
            },
            {
              text: "Identity and Profile Data, such as your name, username or similar identifiers, photographs, gender, data about previous visits, preferred visit time, virtual try-on photos, extent of hair loss, photographs taken at each visit, a hair profile (the fit, and what you tell us of treatments tried, your skin conditions and / or any allergies), the referrals you make or accept, and the consents you give or withdraw, with when you did.",
            },
            {
              text: "Marketing and Communications Data, such as your address, email address, information posted in service requests, offers, wants, feedback, comments, pictures and discussions in our online communities (such as Facebook and Instagram pages administered by us etc.) and chat boxes, responses to user surveys and polls, your preferences in receiving marketing communications from us and our third parties, and your communication preferences. We also collect your chat and call records when you communicate with our service professionals through the Platform or with us.",
            },
            {
              text: "Technical Data, which includes your IP address, browser type, internet service provider, details of operating system, access time, page views, device ID, device type, frequency of visiting our website and use of the Platform, website activity, clicks, date and time stamps, location data, and other technology on the devices that you use to access the Platform.",
            },
            {
              text: "Transaction Data, such as details of the Services you have availed, a limited portion of your credit or debit card details for tracking transactions that are provided to us by payment processors, and UPI IDs and UPI transaction references for processing payments, and payment, refund, and credits.",
            },
            {
              text: "Usage Data, which includes information about how you use the Services, your activity on the Platform, booking history, user taps and clicks, user interests, time spent on the Platform, details about user journey on the Platform, and page views.",
            },
          ],
        },
        {
          text: "We also collect, use, and share aggregated data such as statistical or demographic data for any purpose. Aggregated data could be derived from your personal data but is not considered personal data under law as it does not directly or indirectly reveal your identity. However, if we combine or connect aggregated data with your personal data so that it can directly or indirectly identify you, we treat the combined data as personal data which will be used in accordance with this Privacy Policy.",
        },
      ],
    },
    {
      heading: "What happens if I refuse to provide my personal data?",
      blocks: [
        {
          paragraph:
            "Where we need to collect personal data by law, or under the terms of a contract (such as the Terms), and you fail to provide that data when requested, we may not be able to perform the contract (for example, to provide you with the Services). In this case, we may have to cancel or limit your access to the Services.",
        },
      ],
    },
    {
      heading: "How do we collect personal data?",
      blocks: [
        {
          text: "We use different methods to collect personal data from and about you including through:",
          items: [
            {
              text: "Direct Interactions. You provide us your personal data when you interact with us. This includes personal data you provide when you: (i) create an account or profile with us; (ii) use our Services or carry out other activities in connection with the Services; (iii) enter a promotion, user poll, or online surveys; (iv) request marketing communications to be sent to you; or (v) report a problem with the Platform and/or our Services, give us feedback or contact us.",
            },
            {
              text: "Automated technologies or interactions. Each time you visit the Platform or use the Services, we will automatically collect Technical Data about your equipment, browsing actions, and patterns. We collect this personal data by using cookies, web beacons, pixel tags, server logs, and other similar technologies. We may also receive Technical Data about you if you visit other websites or apps that employ our cookies.",
            },
            {
              text: "Third parties or publicly available sources. We will receive personal data about you from various third parties: (i) technical data from analytics providers such as Google, Facebook / Meta and advertising networks; (ii) identity and profile-related data and contact data from service professionals, publicly available sources, etc.; and (iii) personal data about you from our affiliate entities.",
            },
          ],
        },
      ],
    },
    {
      heading: "How do we use your personal data?",
      blocks: [
        {
          text: "We will only use your personal data when the law allows us to. Most commonly, we will use your personal data where we need to provide you with the Services, or where we need to comply with a legal obligation. We use your personal data for the following purposes:",
          items: [
            {
              text: "to verify your identity to register you as a user, and create your user account with us on the Platform;",
            },
            {
              text: "to provide the Services to you;",
            },
            {
              text: "to monitor trends and personalise your experience;",
            },
            {
              text: "to improve the functionality of our Services based on the information and feedback we receive from you, including how you found us;",
            },
            {
              text: "to improve customer service to effectively respond to your Service requests and support needs;",
            },
            {
              text: "to help our Customer Care team respond to your messages, for which we may use automated tools, including artificial intelligence, to assess a message’s tone so that a concern reaches the right person sooner;",
            },
            {
              text: "to track transactions and process payments;",
            },
            {
              text: "to send periodic notifications to manage our relationship with you including to notify you the next visit based on the previous visit, or of changes to the Services, or to send you information and updates pertaining to the Services you have availed, and / or to receive occasional company news and updates related to us or the Services;",
            },
            {
              text: "to assist with the facilitation of the Services offered to you, including to send you information and updates about the Services you have availed;",
            },
            {
              text: "to market and advertise the Services to you;",
            },
            {
              text: "to comply with legal obligations;",
            },
            {
              text: "to administer and protect our business and the Services, including for troubleshooting, data analysis, system testing, and performing internal operations;",
            },
            {
              text: "to improve our business and delivery models;",
            },
            {
              text: "to perform our obligations that arise out of the arrangement we are about to enter or have entered with you;",
            },
            {
              text: "to enforce our Terms; and",
            },
            {
              text: "to respond to court orders, establish or exercise our legal rights, or defend ourselves against legal claims.",
            },
          ],
        },
        {
          text: "You agree and acknowledge that by using our Services and creating an account with us on the Platform, you authorise us (including our employees and / or delivery professionals and / or associate partners and affiliates) to contact you via email, phone, or otherwise. This is to provide the Services to you and ensure that you are aware of all the features of the Services and for related purposes.",
        },
        {
          text: "You agree and acknowledge that any and all information pertaining to you, whether or not you directly provide it to us (via the Services or otherwise), including but not limited to personal correspondence such as emails, instructions from you, etc., may be collected, compiled, and shared by us in order to render the Services to you. This may include but not be limited to our employees and / or service professionals, vendors, social media companies, third-party service providers (such as, YouCam (Perfect Corp), for the virtual try-on; Zoho, for our customer records and invoices; Razorpay, for payments; PostHog, for measuring how the Platform is used; and our WhatsApp messaging providers), storage providers (such as, Cloudflare), data analytics providers, consultants, lawyers, and auditors. We may also share this information with other entities in the Mane Man group in connection with the above-mentioned purposes.",
        },
        {
          text: "You agree and acknowledge that we may share data without your consent, when it is required by law or by any court or government agency or authority to disclose such information. Such disclosures are made in good faith and belief that it is reasonably necessary to do so for enforcing this Privacy Policy or the Terms, or in order to comply with any applicable laws and regulations.",
        },
      ],
    },
    {
      heading: "Cookies",
      blocks: [
        {
          text: "Cookies are small files that a site or its service provider transfers to your device’s hard drive through your web browser (if you permit it to) that enables the sites or service providers’ systems to recognise your browser and capture and remember certain information.",
        },
        {
          text: "We use cookies to help us distinguish you from other users of the Platform, understand and save your preferences for future visits, keep track of advertisements and compile aggregate data about site traffic and site interaction so that we can offer you a seamless user experience. We may contact third-party service providers to assist us in better understanding our site visitors. These service providers are not permitted to use the information collected on our behalf except to help us conduct and improve our business.",
        },
        {
          text: "PostHog, which measures how the Platform is used, keeps a random code in your browser’s storage, so that your visits from that browser are counted together until you decline cookies or clear your browser’s storage. Once you have proved your number, the site also keeps there the key PostHog knows you by, until you decline cookies. It is described under “How the site and the app are used”.",
        },
        {
          text: "Additionally, you may encounter cookies or other similar devices on certain pages of the Platform that are placed by third parties. We do not control the use of cookies by third parties. If you send us personal correspondence, such as emails, or if other users or third parties send us correspondence about your activities or postings on the Platform, we may collect such information within a file specific to you.",
        },
      ],
    },
    {
      heading: "Measuring our advertising",
      blocks: [
        {
          text: "We advertise on Google and on Meta (Facebook and Instagram). To learn which of our ads bring us clients, we tell them when someone leaves their details with us, books or has a consultation, or pays for a visit.",
        },
        {
          lead: "What we share:",
          text: "your phone number and your name, hashed: turned by a one-way formula into codes Google and Meta compare with their own records, so they are not sent as they are. Meta is also given the city, state and pincode of the address we visit, hashed the same way, and Google the pincode as it is, to match the address with your name. With them go the ad’s click code in the link or WhatsApp chat you came by, if there was one; what happened and when; and, for a payment, its amount. Unless you decline cookies on our cookie bar, we also share Google’s and Meta’s cookie codes, your device’s IP address and your browser’s type, which help them recognise you.",
        },
        {
          lead: "Why:",
          text: "Google and Meta match what we send with their own records, to tell us which of our ads worked and to show our ads to people more likely to need us. Their own privacy policies say how they handle it.",
        },
        {
          lead: "To stop:",
          text: "decline cookies on our cookie bar to keep their cookies off this site; Cookie choices, in our pages’ footer, brings the bar back to change your answer. To stop us sharing your details for this altogether, write to grievance@maneman.in and we will stop within seven days.",
        },
      ],
    },
    {
      heading: "How the site and the app are used",
      blocks: [
        {
          text: "We use PostHog to learn how people use our website and our app: which pages and screens they open, what they tap, where they stop, and which of our steps they complete, so that we can make them easier to use, and so that our team can contact clients who seem to need help. PostHog keeps this for us in the European Union.",
        },
        {
          lead: "Recordings:",
          text: "PostHog also records some visits, so we can watch how a page or screen was used. Everything you type is hidden, and so are your photos, your try-on looks and the details you give us. In the app, all text is hidden as well, so a recording shows only the layout, your taps and which screens you opened.",
        },
        {
          lead: "What PostHog is told of you:",
          text: "your name and phone number, so that our team can find your visits when they help you, and never your address. We tell it from whichever comes first: proving your number on our website with the code we send you on WhatsApp, signing in to the app, or your first booking with us, however it was made. With your name and number we tell it the city we serve you in, your stage with us, how you found us, your package, whether you have agreed to hear from us on WhatsApp, the month you first came to us, and when your consultation and fitting are booked and done, when you pay or are refunded, when a visit is missed, when you raise an issue, and which messages our team sends you on WhatsApp because of how you use the Platform.",
        },
        {
          lead: "To stop:",
          text: "on the website, decline cookies on our cookie bar, or change your answer with Cookie choices in our pages’ footer, and PostHog stops measuring your visits to the site at once. In the app, turn off “Help improve the app” in Profile, under Privacy and messages: we stop sending PostHog anything of you, and ask it to delete what it holds. Deleting your account deletes it too.",
        },
      ],
    },
    {
      heading: "Disclosures of your personal data",
      blocks: [
        {
          text: "We may share your personal data with third parties set out below for the purposes set out in Section 5:",
          items: [
            {
              text: "Internal third parties, which are other companies within the Mane Man group of companies.",
            },
            {
              text: "External third parties such as:",
              items: [
                {
                  text: "trusted third parties such as our associate partners, and service providers that provide services for us or on our behalf. This includes hosting and operating our Platform, providing marketing assistance, conducting our business, processing payments and transaction-related processes, transmitting content, and providing our Services to you;",
                },
                {
                  text: "analytic service providers and advertising networks that conduct web analytics for us to help us improve the Platform. These analytics providers may use cookies and other technologies to perform their services;",
                },
                {
                  text: "other registered users on our Platform upon your request or where you explicitly consent to such disclosure; and",
                },
                {
                  text: "regulators and other bodies, as required by law or regulation.",
                },
              ],
            },
          ],
        },
        {
          text: "We require all third parties to respect the security of your personal data and to treat it in accordance with the law. We do not allow our third-party service providers to use your personal data for their own purposes and only permit them to process your personal data for specified purposes and in accordance with our instructions.",
        },
      ],
    },
    {
      heading: "What are your rights in relation to your personal data?",
      blocks: [
        {
          lead: "Access and Updating your Personal Data:",
          text: "You hereby warrant that all personal data that you provide us with is accurate, up-to-date, and true. When you use our Services, we make best efforts to provide you with the ability to access and correct inaccurate or deficient data, subject to any legal requirements. You can request Mane Man for a copy of your personal data by sending an email to grievance@maneman.in. Mane Man may take up to 30 (thirty) working days to respond to such request.",
        },
        {
          lead: "Opting-out of Marketing and Promotional Communications:",
          text: "When we send you marketing and promotional content through email, we make best efforts to provide you with the ability to opt-out of such communications by using the opt-out instructions provided in such emails. You understand and acknowledge that it may take us up to 30 (thirty) working days to give effect to your opt-out request. Please note that we may still send you emails about your user account or any Services you have requested or received from us.",
        },
      ],
    },
    {
      heading: "How can I delete my account and personal data with you?",
      blocks: [
        {
          paragraph:
            "Notwithstanding anything contained in the Terms, you may delete your account as well as your personal data stored with Mane Man by sending an email to grievance@maneman.in. Mane Man may take up to 30 (thirty) working days to process your request. Once your account is deleted, you will lose access to all Services. For avoidance of doubt, it is hereby clarified that all data with respect to transactions performed by you on the Platform will be retained in accordance with applicable law.",
        },
      ],
    },
    {
      heading: "Transfers of your personal data",
      blocks: [
        {
          text: "We comply with applicable laws in respect of storage and transfers of personal data. As a part of your use of the Services, the information and personal data you provide to us may be transferred to and stored in countries other than India. This may happen if any of our servers are from time to time located in a country other than India, or one of our vendors, partners, or service providers is located in a country other than India.",
        },
        {
          text: "By submitting your information and personal data to us, you agree to the transfer, storage, and processing of such information and personal data in the manner described above.",
        },
      ],
    },
    {
      heading: "Data security",
      blocks: [
        {
          text: "We implement appropriate security measures and privacy-protective features on our Platform to protect your personal data from unauthorised access and disclosure, and follow standards prescribed by applicable law.",
        },
        {
          text: "Members of our Customer Care team may be notified of the messages you send us, with a preview of their content, on the phones they use for their work, so that they can reply to you sooner.",
        },
        {
          text: "Where you have chosen a password that enables you to access certain parts of the Services, you are responsible for keeping this password secret and confidential. We will not be responsible for any unauthorised use of your information, or for any lost, stolen, or compromised passwords, or for any activity on your user account due to such unauthorised disclosure of your password. In the event your password has been compromised in any manner whatsoever, you should promptly notify us to enable us to initiate a change of password.",
        },
      ],
    },
    {
      heading: "Data retention",
      blocks: [
        {
          text: "You agree and acknowledge that your personal data will continue to be stored and retained by us for as long as necessary to fulfil our stated purpose(s) and for a reasonable period after the termination of your account on the Platform or access to the Services to comply with our legal rights and obligations.",
        },
        {
          text: "In some circumstances, we may aggregate your personal data (so that it can no longer be associated with you) for research or statistical purposes, in which case we may use this information indefinitely without further notice to you.",
        },
      ],
    },
    {
      heading: "Corporate transactions",
      blocks: [
        {
          paragraph:
            "You are aware that in the event we go through a business transition, such as a merger, acquisition by another organisation, or sale of all or a portion of our assets, your personal data might be among the assets transferred (“Corporate Transaction”). You are hereby deemed to have consented to the transfer of your personal data in case of such a Corporate Transaction.",
        },
      ],
    },
    {
      heading: "Contact information, grievance redressal officer, & data protection officer",
      blocks: [
        {
          text: "If you have any questions about this Privacy Policy, how we process or handle your personal data, or otherwise, you may reach out to us, with your queries, grievances, feedback, and comments at grievance@maneman.in or contact our grievance redressal and data protection officer whose contact details are provided below:",
          items: [
            {
              paragraph: "Grievance Redressal Officer & Data Protection Officer",
            },
            {
              lines: [
                "Name: Adwate Kumar",
                "Designation: Co-founder and COO",
                "Email: grievance@maneman.in",
                "Address: D-13 Ground Floor, CC Colony, Malka Ganj, Delhi 110007",
              ],
            },
          ],
        },
      ],
    },
  ],
};
