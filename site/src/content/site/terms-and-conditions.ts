// The terms and conditions, as counsel drafted it, with its blanks filled and its brackets settled (docs/open-points.md, item 188).
// Version 1.01 takes out paying Mane Man by UPI outside Razorpay (docs/decisions/0257-razorpay-only.md). Version 1.02
// has a fit ordered on a Free Visit paid in the app before it begins (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).
// Version 1.03 says "hair patch" (docs/decisions/0387-hair-patch.md). Version 1.04 has the guarantee's clause name the
// 48 hours the aftercare policy keeps the hair patch dry for (aftercare.ts).

import type { LegalPage } from "./legal.ts";

export const termsAndConditions: LegalPage = {
  publish: true,
  approved: true,
  title: "Terms and Conditions",
  version: {
    number: "1.04",
    date: "23 December 2026",
  },
  intro: [
    "These terms and conditions (“Terms”) govern the use of services made available on or through https://maneman.in and https://app.maneman.in (the “Platform”, and together with the services made available on or through the Platform, the “Services”). These Terms also include our privacy policy, available at https://maneman.in/privacy (“Privacy Policy”), and any guidelines, additional, or supplemental terms, policies, and disclaimers made available or issued by us from time to time (“Supplemental Terms”). The Privacy Policy and the Supplemental Terms form an integral part of these Terms. In the event of a conflict between these Terms and the Supplemental Terms with respect to applicable Services, the Supplemental Terms will prevail, except that these Terms prevail over the terms of any promotional offer, including our offer terms, available at https://maneman.in/offer-terms.",
    "The Terms constitute a binding and enforceable legal contract between Mane Man Private Limited (a company incorporated under the Companies Act, 2013 with its registered address at D-13 Ground Floor, CC Colony, Malka Ganj, Delhi 110007 and its principal place of business at Gurugram, Haryana) and its affiliates (“Mane Man”, “we”, “us”, or “our”), and you, a user of the Services (“you” or “Customer”). By using the Services, you represent and warrant that you have full legal capacity and authority to agree to and bind yourself to these Terms. If you represent any other person, you confirm and represent that you have the necessary power and authority to bind such person to these Terms.",
    "By using the Services, you agree that you have read, understood, and are bound by, these Terms, as amended from time to time, and that you will comply with the requirements listed here. These Terms expressly supersede any prior written agreements with you. If you do not agree to these Terms, or comply with the requirements listed here, please do not use the Services.",
  ],
  sections: [
    {
      heading: "Services",
      blocks: [
        {
          text: "We are engaged in the business of fitting and servicing non-surgical hair patches for our Customers at their homes or otherwise (“Services”). The Services will be rendered by our employees or contractors (“Technicians”) and they do not have the right or the ability to bind or represent us with you (other than to render the Services), and thus you are informed that you must not make any changes or amendments to the Services that you have availed through the Platform by directly discussing and / or agreeing with the Technician.",
        },
        {
          text: "The Platform is for your personal and non-commercial use only, unless otherwise agreed upon in accordance with the terms of a separate agreement. Please note that the Platform is intended for use only within India.",
        },
        {
          text: "A key part of the Services is Mane Man’s ability to send you text messages, electronic mails, or WhatsApp messages, including in connection with your bookings, your utilisation of the Services, or as a part of its promotional and marketing strategies. While you may opt out of receiving these text messages by contacting Mane Man at grievance@maneman.in or through the in-Platform settings, you agree and acknowledge that this may impact Mane Man’s ability to provide the Services (or a part of the Services) to you.",
        },
        {
          text: "In certain instances, you may be required to furnish identification proof to avail the Services, and hereby agree to do so. A failure to comply with this request may result in your inability to use the Services.",
        },
        {
          lead: "Try-on Photos:",
          text: "In order to give you an indication of how the hair patch will look on you, we have an arrangement with YouCam (Perfect Corp), which is a service which generates a simulation of how the different hair patches, hair colors, haircuts, and your face will look. You will need to share your photograph with YouCam if you wish to select this option: we send it to YouCam, which keeps its copy for 30 (thirty) days, and we delete our copy within the hour, except a small copy kept with the simulation for up to 14 (fourteen) days; we never use your photograph to train any model. Before the simulation is made, you share your name and mobile number with us. We will send the simulation to that WhatsApp number, and show it on the Platform to the browser that shared the number, once it is ready. The simulation itself will be kept for 14 (fourteen) days. If you then book a visit while the simulation is retained, we keep a small copy of your photograph in your Mane Man Account as your “before” photograph, until you ask us to delete it, and the simulation until the “after” photographs are taken (upon completion of the fit); so that you can see both the photographs when you sign in to your Account. You understand that the simulation generated by YouCam is strictly an illustrative visual approximation, and actual fitting results will vary based on scalp contours, natural hair density, lighting, and physical hair stock.",
        },
        {
          lead: "Fitting Guarantee & Refund:",
          text: "",
          items: [
            {
              text: "In the event that the fit of the hair patch is not satisfactory to you, in your own judgment, in your first fitting of a Customer (that is, this refund guarantee will only apply when you try the hair patch for the first time, and not during routine maintenance, re-bonding, or subsequent service appointments), you may notify us through the Platform within {guarantee_days} days from the date when the hair patch is fitted for the first time for a Customer of the initial fit. We will, at your option, either arrange for a Technician to re-fit the hair patch at no additional charge to you, or provide a full refund of the Fees paid by you for that specific booking, in accordance with the refund mechanisms set out in these Terms (including restoration of any Mane Man Credits, if applicable). Notwithstanding anything set out in this paragraph, this refund guarantee will not apply: (a) in the event that the fit of the hair patch is affected due to abnormal wear, misuse, tampering, failure to follow post-fit curing and aftercare instructions, set out in our aftercare policy, available at https://maneman.in/aftercare (such as wetting the scalp or sweating heavily within the first 48 hours of adhesive bonding), self-removal, or interference by a third-party barber / salon; and (b) unless the hair patch is removed and retrieved by our Technician, for which we will confirm a booking slot at the earliest date reasonably possible.",
            },
            {
              text: "You expressly acknowledge and agree that a re-fit or a refund of the Fees in accordance with this Clause 1.6 shall be your sole and exclusive remedy in respect of an unsatisfactory fit. Upon the removal and retrieval of the hair patch pursuant to this Clause 1.6, Mane Man shall have no liability or obligation to you whatsoever (whether for reputational harm, emotional distress, corrective grooming costs, or otherwise) arising out of the fact that your natural scalp hair was shaved, buzzed, thinned, or cut to prepare your scalp and blend the hair patch during the fitting.",
            },
          ],
        },
        {
          lead: "Mane Man Credits:",
          text: "",
          items: [
            {
              text: "Mane Man may, in its sole discretion, offer promotional codes that may be redeemed for credits, other features or benefits related to the Services, subject to any additional terms that may apply on a promotional code (“Mane Man Credits”).",
            },
            {
              text: "You agree that: (i) you shall use Mane Man Credits in a lawful manner, and only for the purposes specified by such Mane Man Credits; (ii) you shall not duplicate, sell, or transfer the Mane Man Credits in any manner (including by posting such codes on a public forum) unless you have Mane Man’s express prior consent to do so; (iii) Mane Man Credits may be disabled by Mane Man at any time for any reason without any liability to you; (iv) Mane Man Credits are not valid for cash; and (v) Mane Man Credits may expire prior to your use.",
            },
            {
              text: "Mane Man may, at its sole discretion, provide only certain users with Mane Man Credits that may result in different amounts charged for the same or similar services obtained by other users.",
            },
            {
              text: "Mane Man reserves the right to withhold or deduct credits or other features or benefits obtained through the use of Mane Man Credits, by you or any other user, if Mane Man reasonably determines or believes that the use or redemption of the Mane Man Credits was in error, fraudulent, illegal, or in violation of the applicable Mane Man Credit terms or these Terms.",
            },
          ],
        },
      ],
    },
    {
      heading: "Account creation",
      blocks: [
        {
          text: "To avail the Services, you will be required to create an account on the Platform (“Account”). For this Account, you may be required to furnish certain details, including but not limited to your name, address, email address, phone number, photograph, preferred visit time, details on extent of hair loss, any known skin conditions and / or allergies and / or any other health conditions that may potentially affect our ability to provide the Services, details of previous visits, including the type of hair patch fitted. To create an Account, you must be at least 18 years of age, be of sound mind, and not insolvent.",
        },
        {
          text: "You warrant that all information furnished in connection with your Account is and shall remain accurate and true. You agree to promptly update your details on the Platform in the event of any change to or modification of this information.",
        },
        {
          text: "You are solely responsible for maintaining the security and confidentiality of your Account and agree to immediately notify us of any disclosure or unauthorised use of your Account or any other breach of security with respect to your Account.",
        },
        {
          text: "You are liable and accountable for all activities that take place through your Account, including activities performed by persons other than you. We shall not be liable for any unauthorised access to your Account.",
        },
        {
          text: "You agree to receive communications from us regarding: (i) requests for payments; (ii) information about us and the Services; (iii) promotional offers and services from us and our third party partners; and (iv) any other matter in relation to the Services.",
        },
        {
          text: "As part of the effective provision of the Services and quality control purposes, we may request reviews from you about our Technicians.",
        },
      ],
    },
    {
      heading: "Consent to use data",
      blocks: [
        {
          text: "You agree that we may, in accordance with our Privacy Policy, collect and use your personal data. The Privacy Policy is available at https://maneman.in/privacy and it explains the categories of personal data that we collect or otherwise process about you and the manner in which we process such data.",
        },
        {
          text: "In addition to any consent that you have provided to us pursuant to the Privacy Policy, you hereby also consent to us sharing your information with our affiliates or other third-party service providers. We may use information and data pertaining to your use of the Services for provision of the Services, analytics, trend identification, and purposes of statistics to further enhance the effectiveness and efficiency of our Services, and provision of beneficial schemes, new offers, and for experience enhancement.",
        },
        {
          text: "Subject to applicable laws, we may be directed by law enforcement agencies or the government and related bodies to disclose data in relation to you in connection with criminal or civil proceedings. You understand and agree that in such instances we shall have the right to share such data with relevant agencies or bodies.",
        },
      ],
    },
    {
      heading: "Bookings",
      blocks: [
        {
          lead: "Orders:",
          text: "",
          items: [
            {
              text: "The Platform permits you to request the Services at a time of your choosing based on available slots. To make a booking, you should follow the instructions on the Platform and provide necessary information. Please note that we provide our Services in specific areas, and if you are booking a slot at an address which is not within the serviceable area, then we will not be able to take the booking.",
            },
            {
              text: "Notwithstanding as set out in Section 4.1(a), the first visit by our Technician is a free consultation (“Free Visit”), and there is no obligation to order the Services at the end of the Free Visit. During the Free Visit, you will be able to understand the Services that we provide, that is, the available options of hair patch, the fitting, and the cut. The Free Visit can be availed only once per individual. The process for booking the Free Visit or the Service will be the same except that no payment will be required to book the Free Visit.",
            },
          ],
        },
        {
          lead: "Confirmation:",
          text: "",
          items: [
            {
              text: "Once your booking is made, we will provide confirmation of the booking via WhatsApp or SMS. Thereafter, once a Technician has been identified for the requested Services, you shall receive further intimation through WhatsApp or SMS.",
            },
            {
              text: "In case during a Free Visit, if you choose to order the Services during the Free Visit, then the payment will be made through the Platform once you approve the hair patch selected with the Technician, and before the fit begins.",
            },
          ],
        },
        {
          lead: "Cancellations:",
          text: "",
          items: [
            {
              text: "Until 24 (twenty-four) hours before the time slot of the booking, you can cancel or move a booking free of charge, and in such a case, the booking amount that has been paid by you will be set-off against the next / re-scheduled booking made by you, or you can choose to seek a refund of the booking amount or the Mane Man Credits. The cancellation charges are set out below in Annexure 1 to these Terms. Mane Man may, at its discretion, levy a lower charge or no charge.",
            },
            {
              text: "If for any reason, we need to re-schedule the booking slot, then you will not be charged any amount for that, and you will be given an option to select a new booking slot, or get a refund of the booking amount or Mane Man Credits.",
            },
            {
              text: "If a Technician arrives at the booking address at the agreed time slot and, within 15 minutes of the booking time, does not receive a response from you after trying to get in touch with you, or if you are not available at the booking address, then it will be deemed to be a cancellation by you.",
            },
            {
              text: "It is clarified that the refund of Mane Man Credits will mean that the Mane Man Credits which had been debited against a Service will be refunded to the Account, and which Mane Man Credits can then be used again by you.",
            },
          ],
        },
      ],
    },
    {
      heading: "Pricing, fees, and payment terms",
      blocks: [
        {
          text: "Mane Man reserves the right to charge you for the different Services you may avail and / or for any other facilities you may opt for, from time to time, on or via the Platform.",
        },
        {
          lead: "Fees in respect of Services:",
          text: "",
          items: [
            {
              text: "In respect of Services that you seek to avail through the Platform, you shall be required to pay the booking amount (“Fees”) to Mane Man at the time of making the booking, through the Platform or by a payment link sent by Mane Man. Provided that: (i) in case during a Free Visit, if you choose to order the Services, the payment will be made through the Platform once you approve the hair patch selected with the Technician, and before the fit begins; and (ii) in case you wish to choose any other Service for which the Fees is higher than what you had originally booked at the time of the confirmation, the difference will be paid once the fit has been completed by the Technician. Please note that the Technician should never be paid any amount, and all amounts should be paid only to Mane Man, through the Platform or by a payment link sent by Mane Man.",
            },
            {
              text: "Mane Man shall notify you of the applicable Fees and the payment methods at the time of booking. Generally, you may make payments for Services through UPI, credit cards, debit cards, net banking, or wallets, on the Platform or by a payment link sent by Mane Man, or using Mane Man Credits. We have the right to modify and otherwise restrict the modes of payment available to you.",
            },
            {
              lead: "Taxes:",
              text: "All Fees shall be inclusive of Good and Services Taxes.",
            },
            {
              text: "Mane Man reserves the right to reasonably amend the Fees at any time at its sole discretion. A change in Fees shall not impact any bookings that have been confirmed before the publication of the revised Fees on the Platform.",
            },
            {
              text: "Subject to as otherwise set out in these Terms, the Fees that you pay are final and non-refundable, unless otherwise determined by Mane Man or required by the applicable laws.",
            },
          ],
        },
        {
          lead: "Payment Processors:",
          text: "We may use a third-party payment processor (“Payment Processor”) to bill you through your selected mode of payment. The processing of payments will be subject to the terms and policies of such Payment Processor in addition to these Terms. We shall not be liable for any error of the Payment Processor. In the event of any unsuccessful payment, the money debited shall be credited in accordance with the terms of the Payment Processor.",
        },
        {
          lead: "Processing of Refunds:",
          text: "Where you are entitled to a refund of the Fees in accordance with these Terms, we will initiate and process such refund within 5 (five) to 7 (seven) working days from the date on which your refund request is approved by us. All refunds of Fees shall be credited exclusively to the original mode of payment used by you at the time of the booking, and any portion of the booking paid using Mane Man Credits shall be restored directly to your Account. You acknowledge that while we will initiate the refund within the aforementioned timeline, the actual time taken for the funds to reflect in your bank, card, or wallet account is subject to the timelines and policies of your issuing bank and our Payment Processor, and Mane Man shall not be liable for any delays attributable to such third parties.",
        },
        {
          lead: "Subscriptions:",
          text: 'Mane Man may from time to time offer subscription packages, bundles, membership plans, prepaid service packs or such other offerings (howsoever named) ("Plans") for monetary consideration. The Plans may provide you with certain additional benefits, which may include the ability to avail discounted Services, as may be specified by us from time to time. You acknowledge and agree that such Plans (howsoever named) shall be subject to additional terms and conditions, including but not limited to their validity period, cancellation, refund conditions, redemption restrictions, and other policies applicable to the relevant Plan, that will be deemed to be an integral part of these Terms.',
        },
      ],
    },
    {
      heading: "Customer conduct",
      blocks: [
        {
          text: "Mane Man prohibits discrimination against our Technicians, including on the basis of race, religion, caste, national origin, disability, sexual orientation, sex, marital status, gender identity, age, or any other characteristic that may be protected under applicable law. Such discrimination includes but is not limited to any refusal to accept Services based on any of these characteristics.",
        },
        {
          text: "We request that you treat the Technician with courtesy and respect, and that you provide them with a safe, clean, and appropriate location to perform the Services. We will be entitled to refuse to perform Services if you have not provided a safe, clean, and appropriate location for the Technician, or you behave towards them in a manner which is discourteous, disrespectful, abusive, or otherwise inappropriate. We reserve the right to withhold access to the Services and otherwise limit your access to Services at our absolute discretion if you behave towards any Technician in a manner which is discourteous, disrespectful, or abusive, or which we otherwise deem to be inappropriate or unlawful.",
        },
        {
          text: "You agree that you will be liable for discriminating against Technicians or for any failure, intentional or otherwise, to provide the Technicians a safe, clean, and appropriate location for them to perform the Services. Additionally, you will also disclose any and all information that may have a bearing on the ability of the Technician to perform the Services or impact the Technician’s health, safety, or well-being.",
        },
        {
          text: "You agree that in the event a Technician behaves in a manner that is discourteous, disrespectful, abusive, inappropriate, or in violation of the law, you shall be required to report such incident to grievance@maneman.in at the earliest but in any event within 48 (forty eight) hours of such incident.",
        },
      ],
    },
    {
      heading: "Third party services",
      blocks: [
        {
          text: "The Platform may include services, content, documents, and information owned by, licensed to, or otherwise made available by, a third party (“Third Party Services”) and contain links to Third Party Services. You understand and acknowledge that Third Party Services are the sole responsibility of the third party that created or provided it and that use of such Third Party Services is solely at your own risk.",
        },
        {
          text: "We make no representations and exclude all warranties and liabilities arising out of or pertaining to such Third Party Services, including their accuracy or completeness. Should you avail a Third Party Service, you shall be governed and bound by the terms and conditions and privacy policy of the third parties providing the Third Party Services. Further, all intellectual property rights in and to Third Party Services are the property of the respective third parties.",
        },
      ],
    },
    {
      heading: "Your responsibilities",
      blocks: [
        {
          lead: "Medical Disclosures and Suitability:",
          text: "Notwithstanding anything in these Terms, you acknowledge and understand that a hair patch is physically bonded to your scalp / skin. Accordingly, in addition to the details furnished at the time of creating your Account, it is your sole responsibility to inform us and the Technician of any pre-existing or new skin conditions, sensitivities, allergies, or ongoing medical or dermatological treatments prior to the commencement of the fitting. If, based on such disclosure or upon physical inspection prior to the fit, we or the Technician determine in our reasonable discretion that a hair patch is unsuitable or unsafe for your skin or scalp, we or the Technician will inform you accordingly and will not proceed with the fitting. In such an event, if you have already paid the Fees for the booking, we will refund the Fees paid by you for that booking.",
        },
        {
          lead: "Consent to Scalp Preparation, Shaving, and Hair Trimming:",
          text: "",
          items: [
            {
              text: "You understand and acknowledge that the proper installation of a hair patch requires the physical preparation of your scalp and existing natural hair, which typically includes: (i) shaving or buzzing a section of your existing scalp hair so that the base of the hair patch can bond directly to bare skin; (ii) applying scalp cleansers, bonding adhesives, tapes, and removal solvents to your scalp; and (iii) cutting, thinning, and styling your remaining natural perimeter hair to blend with the hair patch. By proceeding with a fitting, you grant your express, informed consent to us to perform these actions.",
            },
            {
              text: "You acknowledge that the shaving, buzzing, and cutting of your natural hair is irreversible until your hair naturally regrows. Accordingly, if a fitting is discontinued prior to completion (including due to a skin sensitivity or adverse reaction identified after scalp preparation under Clause 8.1), or if the hair patch is subsequently removed for any reason (including pursuant to the Fitting Guarantee under Clause 1.6), you accept that your natural hair will remain in its shaved and trimmed state, and we will not be liable for any loss, damage, or expense resulting from such alteration to your natural hair.",
            },
            {
              text: "If, at the time of the fitting, you refuse to permit the Technician to shave or prepare the required area of your scalp, the Technician shall be entitled to decline to proceed with the fitting, or, if we agree at your request to fit the hair patch without standard scalp shaving, the Fitting Guarantee and refund right under Clause 1.6 shall stand automatically void and inapplicable to such fitting.",
            },
          ],
        },
        {
          text: "You represent and warrant that all information that you provide in relation to the Services is complete, true, and correct on the date of agreeing to these Terms and shall continue to be complete, true, and correct while you avail the Services. Should any information that you provide change during the existence of these Terms, you undertake to immediately bring such change to our notice. We do not accept any responsibility or liability for any loss or damage that you may suffer or incur if any information, documentation, material, or data, provided to avail the Services is incorrect, incomplete, inaccurate, or misleading or if you fail to disclose any material fact.",
        },
        {
          text: "You shall extend all cooperation to us in our defence of any proceedings that may be initiated against us due to a breach of your obligations or covenants under these Terms.",
        },
        {
          text: "You warrant that you shall not engage in any activity that interferes with or disrupts the Services.",
        },
        {
          text: "You shall not directly or indirectly, in any capacity, solicit, attempt to influence, engage, approach, or accept or encourage the solicitations or approach of, a Technician from whom you have availed Services, to either terminate or otherwise cease their employment or contract with us, or avail services the same as or similar to the Services independently, without booking the Services through your Account.",
        },
      ],
    },
    {
      heading: "Term and termination",
      blocks: [
        {
          text: "These Terms shall remain in effect unless terminated in accordance with the terms hereunder.",
        },
        {
          text: "We may restrict, deactivate, or terminate your access to, or use of, the Services, or any portion thereof:",
          items: [
            {
              text: "immediately and at any point at our sole discretion: (i) if you violate or breach any of the obligations, responsibilities, or covenants under these Terms; (ii) when you cease to become a user of our Services; (iii) if you do not, or are likely not to qualify under applicable law, or the standards and policies of Mane Man or its affiliates, to access and use the Services; (iv) upon 30 days’ prior written notice to you; or (v) immediately for any legitimate business, legal, or regulatory reason.",
            },
            {
              text: "You may terminate these Terms, at any time, for any reason by sending a notice to Mane Man at grievance@maneman.in.",
            },
            {
              text: "Upon termination of these Terms: (i) the Account will expire; (ii) the Services will “time-out” and any Fees which has already been paid by you will be refunded to you; and (iii) these Terms shall terminate, except for those clauses that are expressly, or by implication, intended to survive termination or expiry.",
            },
          ],
        },
      ],
    },
    {
      heading: "Disclaimers and warranties",
      blocks: [
        {
          text: "Other than as otherwise set out in these Terms and except as mandated by applicable laws, the Services are provided on an “as is” basis without warranty of any kind, express, implied, statutory or otherwise, including without limitation the implied warranties of title, non-infringement, merchantability, or fitness for a particular purpose. Without limiting the foregoing, we make no warranty that the Services will meet your requirements or expectations.",
        },
        {
          text: "You acknowledge that the base and hair of a hair patch are consumable items that naturally degrade and wear down with use, and that the longevity of a hair patch depends significantly on your personal lifestyle, physiology, and adherence to maintenance and aftercare instructions (set out in our aftercare policy, available at https://maneman.in/aftercare). Consequently, any timelines or replacement intervals communicated to you by us, the Technician, or on the Platform are indicative estimates based on typical usage and do not constitute a warranty, guarantee, or binding promise regarding the lifespan of the hair patch.",
        },
        {
          text: "No advice or information, whether oral or written, obtained by you from us shall create any warranty that is not expressly stated in the Terms.",
        },
        {
          text: "You agree and acknowledge that soliciting or receiving services from any Technician independently is solely at your own risk, and in such an event, you waive any rights that you may have under these Terms.",
        },
        {
          text: "You hereby accept full responsibility for any consequences that may arise from your use of the Services, and expressly agree and acknowledge that we shall have absolutely no liability in this regard.",
        },
        {
          text: "To the fullest extent permissible by law, we, our affiliates, and our related parties, each disclaim all liability for any loss or damage arising out of, or due to the failure of the Services to remain operational for any period of time.",
        },
        {
          text: "We will not be liable to you for any indirect, special, incidental, consequential, punitive, or exemplary damages (including without limitation, lost business opportunities, lost revenues, or loss of anticipated profits or any other pecuniary or non-pecuniary loss or damage of any nature whatsoever) arising out of, or relating to these Terms and / or the Services. To the maximum extent permitted by law, our liability shall be limited to the amount of the Fees we receive in respect of a particular booking made on the Platform. Provided that, in no event shall our total liability to you in connection with these Terms exceed the Fees paid in respect of the specific booking made by you.",
        },
        {
          text: "Nothing in these Terms will exclude or limit any warranty implied by law that it would be unlawful to exclude or limit.",
        },
      ],
    },
    {
      heading: "Indemnity",
      blocks: [
        {
          paragraph:
            "You shall indemnify, defend at our option, and hold us, affiliates, and our officers, employees (including the Technicians), directors, agents, and representatives, harmless from and against any claim, demand, lawsuits, judicial proceeding, losses, liabilities, damages, and costs (including, without limitation, all damages, liabilities, settlements, and attorneys’ fees), due to or arising out of the Services, violation of these Terms by you, or any violation of these Terms by any third party who may use your Account.",
        },
      ],
    },
    {
      heading: "Jurisdiction & governing law",
      blocks: [
        {
          paragraph:
            "These Terms shall be governed by and construed and enforced in accordance with the laws of India. Subject to other provisions in this clause, the courts of competent jurisdiction in New Delhi shall have exclusive jurisdiction over all issues arising out of these Terms or the use of the Services.",
        },
      ],
    },
    {
      heading: "Miscellaneous provisions",
      blocks: [
        {
          lead: "Changes to Terms:",
          text: "The Terms are subject to revisions at any time, as determined by us, and all changes are effective immediately upon being posted on the Platform. It is your responsibility to review these Terms periodically for any updates or changes. You will be deemed to have accepted the changes made to these Terms if you continue to use the Platform once it has been posted.",
        },
        {
          lead: "Modification to the Services:",
          text: "We reserve the right at any time to add, modify, or discontinue, temporarily or permanently, the Services (or any part thereof), with or without cause. We shall not be liable for any such addition, modification, suspension, or discontinuation of the Services.",
        },
        {
          lead: "Severability:",
          text: "If any provision of these Terms is determined by any court or other competent authority to be unlawful or unenforceable, the other provisions of these Terms will continue to be in effect. If any unlawful or unenforceable provision would be lawful or enforceable if a part of it were deleted, that part will be deemed to be deleted, and the rest of the provision will continue in effect (unless that would contradict the clear intention of the clause, in which case the entirety of the relevant provision will be deemed to be deleted).",
        },
        {
          lead: "Assignment:",
          text: "You shall not license, sell, transfer, or assign your rights, obligations, or covenants under these Terms, or your Account in any manner without our prior written consent. We may grant or withhold this consent at our sole discretion, subject to any conditions we deem appropriate. We may assign our rights to any of our affiliates, subsidiaries, or parent companies, any successor in interest of any business associated with the Services, or any third party without any prior notice to you.",
        },
        {
          lead: "Notices:",
          text: "All notices, requests, demands, and determinations for us under these Terms (other than routine operational communications) shall be sent to the person set out below:",
          items: [
            {
              lines: ["Name: Adwate Kumar", "Designation: Co-founder and COO", "Email Address: grievance@maneman.in"],
            },
          ],
        },
        {
          lead: "Grievance Redressal:",
          text: "",
          items: [
            {
              text: "You may contact our designated Grievance Redressal Officer / Nodal Officer with any complaints or queries relating to the Services or these Terms through registered post or through email, details of which are provided below:",
            },
            {
              lines: [
                "Name: Adwate Kumar",
                "Designation: Co-founder and COO",
                "Email Address: grievance@maneman.in",
                "Mobile: +91 90079 73247",
              ],
            },
            {
              text: "We will acknowledge your complaint within 48 (forty-eight) hours of receiving it, and resolve it within 30 (thirty) days.",
            },
          ],
        },
        {
          lead: "Third Party Rights:",
          text: "No third party shall have any rights to enforce any terms contained herein.",
        },
        {
          lead: "Force Majeure:",
          text: "We shall have no liability to you if we are prevented from or delayed in performing our obligations, or from carrying on our business, by acts, events, omissions, or accidents beyond our reasonable control, including without limitation, strikes, failure of a utility service or telecommunications network, act of God, war, riot, civil commotion, malicious damage, or compliance with any law or governmental order, rule, regulation, or direction.",
        },
      ],
    },
  ],
  annex: {
    heading: "Annexure 1: Cancellation Policy",
    head: ["Time before Booking Slot", "Cancellation Amount (as percentage of the Fees)"],
    rows: [
      ["More than 24 hours", "0%"],
      ["24 hours or less", "Up to 100%"],
      [
        "If the Technician arrives at the booking address and does not receive a response from you within 15 minutes of the booking time",
        "Up to 100%",
      ],
    ],
    note: "Mane Man may, at its discretion, levy a lower charge or no charge.",
  },
};
