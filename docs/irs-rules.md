# What the IRS asks of a proprietor, and what Bizlog does about it

Bizlog is built around the records a US sole proprietor (Schedule C filer) is asked to keep for expenses, meals, travel and car use. This page is the working record of those rules: what each says, where it comes from, what Bizlog captures because of it, and what's still unsettled. It's here so anyone can check the app against the source and fix it.

**This is not tax advice.** Bizlog guarantees nothing, and you are responsible for your own records and your own filing. A rule here can be out of date or misread. The figures the app itself relies on are in `src/lib/rules.js`, each with the date it was last checked, and a yearly workflow flags any that haven't been; the sources are linked so you can check, and a tax professional can tell you how they apply to you.

_Last checked against the sources below: 12 November 2026._ The publications are reissued every year, so check the current edition. Corrections are welcome as issues or pull requests; a correction that cites a primary source is the most useful kind.

- [Who this covers](#who-this-covers)
- [Records for every expense](#records-for-every-expense)
- [Meals](#meals)
- [Travel away from home](#travel-away-from-home)
- [Car and mileage](#car-and-mileage)
- [Business gifts](#business-gifts)
- [Contractors](#contractors)
- [Equipment, repairs and large purchases](#equipment-repairs-and-large-purchases)
- [Depreciation and amortization](#depreciation-and-amortization)
- [Home office](#home-office)
- [Other categories worth a sentence](#other-categories-worth-a-sentence)
- [Income](#income)
- [Gig work](#gig-work)
- [Income, self-employment tax and estimated tax](#income-self-employment-tax-and-estimated-tax)
- [How long to keep records](#how-long-to-keep-records)
- [What Bizlog doesn't do](#what-bizlog-doesnt-do)
- [Open questions](#open-questions)
- [Sources](#sources)

## Who this covers

A sole proprietor or single-member LLC reporting on Schedule C (Form 1040): freelancers, contractors, shop owners, and people doing gig work such as delivery or rideshare driving. Employees, partnerships and corporations have different rules, and Bizlog doesn't model them.

## Records for every expense

| Rule                                                                                                                                                                                                                                                                                                  | Source                                                      | In Bizlog                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You can't deduct amounts you approximate or estimate; keep a written record (a computer-prepared one counts).                                                                                                                                                                                         | Pub. 463, ch. 5                                             | Each entry has an exact amount and date.                                                                                                                                                                                                                                                                                                                  |
| Records are made at or near the time. A weekly log that accounts for the week's use counts as timely. A literal contemporaneous log isn't required, but a record made at or near the time has a high degree of credibility that a later statement lacks, which needs stronger corroborating evidence. | Pub. 463, ch. 5; Treas. Reg. §1.274-5T(c)(1), (c)(2)(ii)(A) | `Logged At` is stamped when you tap Save, even offline, and never overwritten by the app. An entry logged more than a week after its date is labelled "added later" and counted in the year's report (the week is Bizlog's reading of the weekly-log example, not an IRS number); nothing blocks a late entry, and the Sheet is the person's own to edit. |
| Documentary evidence (a receipt) is required for lodging at any amount and for any other expense of $75 or more. It isn't required for transportation when a receipt isn't readily available. Where it's missing for another reason, the IRS looks at the best proof available.                       | Pub. 463, ch. 5; Treas. Reg. §1.274-5(c)(2)(iii)            | Receipt tray on every expense; "Needs receipt" flag at the thresholds; "I don't have a receipt" records why.                                                                                                                                                                                                                                              |
| A receipt shows enough to establish amount, date, place and essential character. A hotel receipt shows name, location, dates and separate charges. A restaurant receipt shows the name and location, the number of people served, the date and the amount.                                            | Pub. 463, ch. 5; Treas. Reg. §1.274-5(c)(2)(iii)(B)         | Hints on the meal and receipt fields say what a receipt should show.                                                                                                                                                                                                                                                                                      |
| A cancelled check or card statement alone doesn't prove a business purpose.                                                                                                                                                                                                                           | Pub. 463, ch. 5                                             | A `Business Purpose` field on every entry.                                                                                                                                                                                                                                                                                                                |
| Keep records for as long as they may be needed, generally 3 years from the date you file the return that claims the deduction. Car records are kept for each year of the recovery period.                                                                                                             | Pub. 463, ch. 5                                             | Your Sheet and Drive folder are yours to keep; Bizlog never deletes files on its own.                                                                                                                                                                                                                                                                     |

## Meals

- **The limit.** Business meals are deductible at **50%**, and tax and tip are part of the meal; the cost of getting to the meal isn't. (IRC §274(k), (n); Pub. 463, ch. 2.)
- **When a meal counts.** Only in two situations:
  1. **With a business associate.** You (or someone who works for you) are present, the food or drink is provided to you or a business associate, and it isn't lavish or extravagant. A business associate is someone you could reasonably expect to deal with in the active conduct of your business, such as a customer, client, supplier, employee, agent, partner or professional adviser, existing or prospective. (Treas. Reg. §1.274-12(a), (b)(3).)
  2. **Away from home overnight.** Your own meals while travelling on business, when the trip is long enough that you need to stop for substantial sleep or rest. These carry the full travel record below and are subject to §274(d) substantiation. (Pub. 463, ch. 1; Treas. Reg. §1.274-12(a)(4).)
- **What doesn't count.** A meal you eat alone near home, however long the working day, is neither of the above. Entertainment (tickets, golf, a night out) isn't deductible at all; food at an entertainment event is deductible, at 50%, only when it's bought separately or stated separately on the bill, and the separate charge can't be inflated. Taking turns paying for meals mainly for personal reasons deducts nothing for anyone. (Pub. 463, ch. 2.)
- **Standard meal allowance.** On a trip you may use the federal per-diem meal rate instead of actual costs; the 50% limit still applies, and you still keep the time, place and business purpose. (Pub. 463, ch. 1.)
- **Other exceptions to the 50% limit** (meals sold to the public, employee recreational events, expenses reimbursed by a client who gets adequate records, and so on) rarely apply to a sole proprietor logging their own meals, and Bizlog doesn't model them. DOT hours-of-service workers (certain truck, bus, rail, air and maritime workers) deduct 80%; Bizlog doesn't model that either. (Pub. 463, ch. 2; Schedule C instructions, line 24b.)

**In Bizlog.** Choosing the **Meals** category asks what kind of meal it was. _With a business associate_ asks who with, and how they relate to your business; _Away from home overnight_ asks for the trip (below). Both save to their own Sheet columns (`Meal Type`, `Business Associates`). A meal with no kind, or a business meal with nobody named, can still be saved, but the form says what's missing, the Summary counts it under "Worth a second look", and the PDF report lists every meal with who it was with.

## Travel away from home

- **Away from home** means overnight (needing sleep or rest), away from your tax home, which is generally your regular place of business. A trip expected to last, and lasting, more than a year isn't deductible. (Pub. 463, ch. 1.)
- **What to record for each trip:** the amount of each expense, the dates you left and returned, the destination (a city or area), and the business purpose. (Pub. 463, Table 5-1; Treas. Reg. §1.274-5T(b)(2).) Lodging needs a receipt at any amount.
- **Schedule C:** lodging and transportation go on line 24a; meals on a trip go on line 24b. (Schedule C instructions.)

**In Bizlog.** The **Travel** category, and a meal marked _Away from home overnight_, ask for `Travel Destination`, `Travel Start` and `Travel End`. They're separate from the expense's own date, since a flight or hotel is often paid before the trip.

## Car and mileage

- **Per business use**, record the date, the destination, the business purpose and the business miles; keep the year's total miles too. Records are made at or near the time, and a weekly log counts as timely. (Pub. 463, ch. 5, Table 5-1; Treas. Reg. §1.274-5T(c)(2)(ii)(C), (j)(2).) Using the standard mileage rate doesn't waive this.
- **One entry for one use.** A round trip, or uninterrupted business use, may be recorded as a single use, and the regulation's own example is a delivery vehicle making several stops. (Treas. Reg. §1.274-5T(c)(6)(i)(C).)
- **Odometer readings.** The IRS's example log has start and stop odometer columns and a weekly and year-to-date total. It doesn't require readings on every trip, but they make the miles checkable, and the car's total miles for the year can only be backed up by readings. (Pub. 463, Table 5-2.)
- **Sampling.** An adequate record kept for part of the year can stand for the whole year if the periods are representative of the year's use. Bizlog doesn't rely on this; it logs what you enter. (Treas. Reg. §1.274-5T(c)(3)(ii).)
- **The standard mileage rate** — 72.5¢ a mile from 1 January 2026, and **76¢ from 1 July 2026** (IR-2026-29) — covers depreciation, lease payments, maintenance and repairs, gas, oil, insurance and registration, so none of those is deducted separately for the same car. **Parking fees and tolls are deductible on top.** (Pub. 463, ch. 4; Schedule C instructions, line 9.)
- **When you can use it.** If you own the car, you must choose the standard rate in the first year you use it for business (later years may switch to actual expenses). A leased car must use it for the whole lease. You can't use it when you use five or more cars at once, or if you've used a depreciation method other than straight line, MACRS, section 179 or the special allowance on that car. It may be used for a car for hire. (Pub. 463, ch. 4.)
- **Commuting isn't deductible.** Driving between home and your regular workplace is commuting, whatever the distance. Driving is _not_ commuting when you have a regular workplace and go to a temporary location in the same business (one expected to last, and lasting, a year or less); when you go to a temporary location outside the area where you live and normally work; or when your home is your principal place of business and you go to another work location in the same business. (Pub. 463, ch. 4; Schedule C instructions, line 44b.)
- **Schedule C, Part IV** is required for anyone who claims car or truck expenses on line 9 (as the standard mileage rate does) and isn't required to file Form 4562. For each vehicle it asks: **43** when you placed it in service for business; **44** of the miles you drove it in the year, how many were **a** business, **b** commuting and **c** other; **45** whether it was available for personal use during off-duty hours; **46** whether you (or your spouse) have another vehicle available for personal use; **47a** whether you have evidence to support the deduction, and **47b** whether it's written. If you use more than one vehicle, the same information is attached for each. (2026 Schedule C, Part IV; Schedule C instructions, lines 9, 13 and 44b.)

**A log made after the fact.** The rule is the same as for any record: made at or near the time is strongest, and anything later needs corroborating evidence (Treas. Reg. §1.274-5T(c)(1)). Bizlog's **Catch up** brings in a mileage log from an app or spreadsheet, or lists the dates a regular drive falls on (**Repeat a trip**), and every trip still passes through the trip form, dated for the day of the drive and logged as of today. It doesn't treat a pattern as a record: the dates are listed for the person to tick, and each card says it came from a pattern. Whether a reconstructed log is adequate is between the person and the IRS.

**In Bizlog.** Each trip records date, from, to, purpose and miles, with the IRS rate in effect that day. A collapsed **Odometer and vehicle** section takes optional start and end readings (the miles fill in from them, and a mismatch is pointed out) and a vehicle name for people with more than one car. **Parking & tolls** is its own expense category, on Schedule C line 9. The Summary shows each vehicle's year as Part IV, line by line: the business miles come from your trips; the rest (placed in service, the year's odometer readings, commuting miles and the four yes-or-no questions) are saved in a **Vehicles** tab in the Sheet, one row per vehicle per year, with "other" miles worked out as what's left of the odometer total. A new year starts from last year's answers, and the PDF report carries the same lines for your preparer. The mileage-rate table is checked against the IRS page weekly.

## Business gifts

- You can deduct no more than **$25** for gifts you give directly or indirectly to each person during the year. Incidental costs (engraving, packing, shipping) that don't add substantial value aren't counted toward the $25. A gift that could also be entertainment (tickets, say) is treated as entertainment and isn't deductible. (Pub. 463, ch. 3.)
- **Records:** the cost, the date, a description of the gift, the business purpose, and the business relationship of the recipient. A general listing of recipients is enough if it's evident you aren't trying to avoid the $25 limit. (Pub. 463, ch. 5, Table 5-1.)

**In Bizlog.** **Business gifts** is its own category (Schedule C line 27a, Other expenses) and asks who the gift was for and what it was, saved in the `Business Associates` column. The Summary adds up each person's gifts for the year and counts the first $25 of each in the Deductible column, naming anyone who was given more.

## Contractors

- If you pay a contractor in the course of your business, you generally must file Form 1099-NEC with the IRS, and give them a copy, when the year's payments to them reach the threshold: **$2,000 for payments made after 31 December 2025** (it was $600 before, and is indexed to inflation from 2027). It's due January 31. Payments to corporations are generally exempt. It's easiest to have the contractor's Form W-9 before you pay. (IRS Form 1099-NEC FAQ; Instructions for Forms 1099-MISC and 1099-NEC.)

**In Bizlog.** The **Contract labor** category says so when you pick it, and the Summary totals what each payee was paid in the year and points out anyone at or over the threshold.

## Equipment, repairs and large purchases

- Property you'll use for more than a year is generally depreciated over several years (Form 4562), not deducted all at once. Section 179 can allow more in the first year. A **de minimis safe harbor election** lets a business without an audited financial statement deduct purchases of **$2,500 or less per invoice or item** outright; it's made with a statement attached to the return. (Pub. 334; IRS tangible property regulations.)
- Repairs that keep property in working order are deductible now; improvements that add value or extend life are generally depreciated.

**In Bizlog.** **Equipment & tools** and **Repairs & maintenance** carry a sentence on this, and the Summary points out equipment purchases over $2,500. Items you keep and depreciate go in the asset register (below).

## Depreciation and amortization

What a business buys to keep is deducted over several years instead of all at once. Bizlog's **asset register** works out each year's figures as a worksheet for Form 4562; the rules below are the ones it follows. The tables are Publication 946's Appendix A, read out of the publication, and every column of them adds up to exactly 100.

- **Basis** is the cost, less the part used for something other than the business. Section 179 comes off it first, then the special allowance; MACRS depreciates the rest. (Pub. 946, ch. 2 and 4.)
- **MACRS (GDS).** Equipment is 3-, 5-, 7-, 10-, 15- or 20-year property (computers and office machines are 5-year; office furniture and most equipment 7-year; land improvements 15-year). Each year's deduction is the basis times the percentage in Table A-1 (half-year convention). (Pub. 946, Table A-1.)
- **Mid-quarter convention.** It applies instead if more than 40% of the year's depreciable basis was placed in service in the last three months. For that test the basis is reduced by section 179 and the personal-use part, but not by the special allowance; real property, and anything placed in service and disposed of the same year, isn't counted. Tables A-2 to A-5 give the percentages by quarter. (Pub. 946, ch. 4.)
- **Nonresidential real property** (a building, or the business part of a home) is 39 years, mid-month: Table A-7a gives year 1 by the month placed in service (2.461% for January down to 0.107% for December), 2.564% for years 2 to 39, and the last year mirrors the first. Land isn't depreciated.
- **The year of a disposition** gets a fraction of that year's full amount: half under half-year, 12.5%, 37.5%, 62.5% or 87.5% by quarter under mid-quarter, and (months - 0.5) / 12 under mid-month; nothing after. Property placed in service and disposed of in the same year gets none. A sale's gain or loss (Form 4797) isn't computed. (Pub. 946, ch. 4.)
- **Section 179** lets part or all of the cost be expensed in the first year, up to **$2,500,000** for 2025 (phasing out above $4,000,000 of such property placed in service) and **$2,560,000** for 2026 (above $4,090,000), and never more than the business's income for the year, with the excess carried forward. (Instructions for Form 4562; Rev. Proc. 2025-32.)
- **The special (bonus) depreciation allowance** is **100%** of the basis (after section 179) for qualified property acquired and placed in service after 19 January 2025, and **40%** for property acquired before 20 January 2025 and placed in service in 2025. Qualified property is MACRS property with a recovery period of 20 years or less; an election out can be made for a whole class of property in a year. (Instructions for Form 4562; P.L. 119-21.)
- **Amortization.** Start-up costs: up to **$5,000** can be deducted in the first year, reduced dollar for dollar by what the total exceeds **$50,000** (nothing once it reaches $55,000); the rest is amortized in equal monthly parts over **180 months** from the month the business began. A section 197 intangible (goodwill, a bought trademark, a covenant not to compete) is amortized over 180 months from the month acquired. Amortization goes in Schedule C's Part V (other expenses), with Form 4562 Part VI; depreciation and section 179 go on line 13, with Form 4562. (Schedule C instructions; Pub. 535.)

**In Bizlog.** The **Assets, depreciation and amortization** module keeps the register in an Assets tab. The form shows what an asset deducts as it's filled in, and the Summary and PDF show each year's figures, with depreciation for line 13 and amortization for Part V, and take them off the profit figure. The engine is tested against Publication 946's own worked examples, to the dollar (the mid-quarter machine, furniture and computer; the December computer; the April disposal).

**What it doesn't do.** Vehicles (they have their own dollar limits, and aren't depreciated at all if you use the standard mileage rate), listed property, and property used 50% or less for business; the special allowance for property placed in service before 2025, or acquired before 20 January 2025 but placed in service after 2025 (it says so and applies none); the section 179 income limit and its carryover (it flags section 179 over the year's limit, and says the income limit is yours to apply); straight-line or alternative (ADS) depreciation elections; short tax years; and a sale's gain or loss. Property placed in service in a year with no section 179 limit in the rules table is flagged rather than guessed at.

## Home office

- The space must be used **regularly and exclusively** for the business and be the principal place of business, where clients are met, or a separate structure. (Pub. 587.)
- **Simplified method:** $5 for each square foot of the space, up to 300 square feet, so at most $1,500. No depreciation and no carryover, and the deduction can't be more than the gross income from the business use of the home less the business's other expenses. It goes on Schedule C line 30. (Schedule C instructions, Simplified Method Worksheet.)
- **Actual expenses (Form 8829):** the space's share of the home's area times the year's home expenses (mortgage interest, real estate taxes, insurance, rent, repairs, utilities), prorated for the part of the year it was used, plus depreciation of the building (without the land) as 39-year nonresidential real property. The same income limit applies, with the excess carried to the next year. A method is chosen each year. (Pub. 587.)

**In Bizlog.** The **Home office** module takes one record a year: the method, the size of the space (and, for actual expenses, the home's size, the year's expenses, the building's cost and the date first used, and any carryover), and shows the deduction against the business's profit before it. It doesn't handle expenses for the office alone (direct expenses), day-care use, or a home shared between businesses, and it shows the carryover but doesn't track it between years.

## Other categories worth a sentence

| Category                 | What's worth knowing                                                                                                                                                                 | Source                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| Parking & tolls          | Deductible on top of the standard mileage rate. Parking at your regular place of business is commuting.                                                                              | Pub. 463, ch. 4                             |
| Commissions & fees       | What a platform or payment processor keeps (Schedule C line 10).                                                                                                                     | Schedule C instructions                     |
| Insurance                | Business insurance. Health insurance for yourself has its own deduction elsewhere on the return.                                                                                     | Schedule C instructions                     |
| Rent or lease, Utilities | A space in your home is the home-office deduction instead: regular and exclusive business use, and a simplified method of $5 a square foot up to 300 square feet (a $1,500 maximum). | Pub. 587; IRS simplified option page        |
| Taxes & licenses         | Business licenses, permits and state and local business taxes; not your federal income tax or self-employment tax.                                                                   | Schedule C instructions, line 23            |
| Phone & internet         | Only the business share.                                                                                                                                                             | IRS recordkeeping guidance                  |
| Amount, in general       | Log the business part of a partly personal expense, and tax and tip count as part of a meal's cost.                                                                                  | Pub. 463, ch. 2; IRS recordkeeping guidance |
| Paid with                | The IRS suggests keeping business and personal spending apart; a statement alone doesn't prove a purpose.                                                                            | IRS recordkeeping guidance; Pub. 463, ch. 5 |

## Income

- **Schedule C, line 1, gross receipts or sales**, is "all income attributable to your trade or business from all sources": cash and tips as well as checks and payments through apps, with or without a Form 1099. Amounts properly shown on a Form 1099-NEC belong on line 1; if the box 1 total of your Forms 1099-NEC is more than line 1, a statement explaining the difference is attached. (Schedule C instructions, Part I and line 1.)
- **Line 2, returns and allowances**, is what you gave back to customers who returned defective, damaged or unwanted products (or a reduction in price), entered as a positive number and subtracted. (Schedule C instructions, line 2.)
- **Line 6, other business income**, is business income not reported elsewhere in Part I: interest on notes and accounts receivable, scrap sales, bad debts recovered, state fuel tax refunds, prizes and awards related to the business, and similar. (Schedule C instructions, line 6.)
- **Form 1099-K** reports gross payments through a payment app or card processor. Box 1a isn't adjusted for fees, credits, refunds, shipping or discounts; the IRS says the person works out what's deductible from their own records. A 1099-K is required once gross payments exceed **$20,000** and there are more than **200 transactions** (the One Big Beautiful Bill Act reinstated that threshold), but the income is taxable whether or not you receive one. (IRS "What to do with Form 1099-K"; Instructions for Form 1099-K.)
- **Tips** are income. The deduction for qualified tips, where it applies, is claimed on Schedule 1-A, not on Schedule C. (Schedule C instructions.)
- **Line 3 and line 7.** Line 3 is line 1 less line 2; gross profit (line 5) takes cost of goods sold off line 3, and gross income (line 7) adds line 6. (Schedule C.)

**In Bizlog.** **Add income** logs each payment: who paid, what kind, how it arrived, and which Form 1099 to expect. The kinds map onto the lines above (client payments, platform earnings, tips and sales to line 1; a refund given to line 2; other business income to line 6). The hint on the amount suggests logging earnings before a platform's fees, with the fees as an expense, because that is how a 1099-K is reported. The Summary shows income by kind and payer, totals what you expected on each form to compare with the forms that arrive, and works out gross income and a profit figure (income less deductible expenses and mileage). That figure is a worksheet number for a preparer: it takes off no cost of goods sold, depreciation or home office, and it isn't a tax calculation.

## Gig work

- Gig income is taxable even if it's part-time, temporary or paid in cash, and even if you get no Form 1099. Ordinary and necessary business expenses are deductible, and business and personal costs have to be separated. Self-employed gig workers may need to make quarterly estimated payments and pay self-employment tax. (IRS Gig Economy Tax Center.)
- **There is no gig-specific mileage rule.** The general rules above apply: business miles with date, destination, purpose and miles, commuting excluded, the standard rate or actual costs. A shift or delivery run can be one entry (see _One entry for one use_), and the form suggests describing it that way: "DoorDash deliveries, 5–9 pm".
- Commissions and fees a platform keeps, and a card reader's per-sale fees, are expenses (Schedule C line 10): Bizlog has a **Commissions & fees** category for them. The business share of a phone plan goes under **Phone & internet** (line 25).
- A lunch you eat alone between deliveries near home isn't a deductible meal (see _Meals_).

## Income, self-employment tax and estimated tax

The Summary's "What else the IRS expects" block reminds you of the rest of the picture, beyond what Bizlog records:

- **All income is reportable**, including part-time, cash and gig income with no Form 1099. (IRS Gig Economy Tax Center.)
- **Self-employment tax** (Social Security and Medicare) generally applies when you net $400 or more from self-employment. (IRS gig-worker guidance.)
- **Estimated tax** is generally due when you expect to owe $1,000 or more for the year, in four payments: April 15, June 15, September 15 and January 15 (the next business day when one falls on a weekend or holiday). (IRS estimated tax FAQ.)
- **The safe harbors.** You owe no underpayment penalty if your withholding and estimated payments add up to at least the **smaller** of 90% of this year's tax or 100% of last year's tax (110% if last year's adjusted gross income was over $150,000, or $75,000 if married filing separately). The prior-year test needs a prior-year return that covers all 12 months. You also owe no penalty if you owe less than $1,000 when you file, or if you had **no tax liability** last year: a total tax of zero, over a 12-month year, as a US citizen or resident for all of it. (IRS estimated tax FAQ; IRS underpayment penalty page.)
- **For a new business.** The prior-year test looks at last year's return, not this year's income. So someone whose business is new, and whose last return had little or no business income, can often avoid the penalty by paying in 100% (or 110%) of that smaller prior-year figure, even if this year's tax turns out much higher. The IRS pages don't single out new businesses; this is how the general rule works out for them, and a first year's income is hard to predict, so it's worth confirming with a tax professional.
- **A safe harbor protects against the penalty, not the tax.** Whatever the year's return shows is still due when you file.
- **What counts at each installment.** Each required installment is a fourth of the required annual payment. A payment made after an installment's due date goes toward the earliest installment still unpaid, so the test at each due date is whether the cumulative payments so far reach the cumulative installments so far. Withholding is treated as paid in four equal parts on the due dates unless you show otherwise. A prior-year overpayment applied to this year counts as paid on April 15, or on the day it was paid if later. (Form 2210 instructions.)
- **Due dates.** April 15, June 15, September 15 and January 15 of the next year; one that falls on a weekend or a legal holiday moves to the next day that isn't. The holidays that matter are the federal ones plus Emancipation Day (April 16, observed on the nearest weekday), which the IRS observes for filing deadlines: April 18 in 2022 and 2023, January 17, 2023 and January 16, 2024 for the last installments. (Form 2210 instructions; IRS "Estimated tax".)

**In Bizlog.** The **Estimated tax payments** module logs each payment (date, amount, tax year, how, confirmation) and, from last year's tax and optionally this year's expected tax, shows the cumulative installments against what was paid by each date. It uses only what the person enters, since Bizlog can't know the tax for the year, and it shows where payments stand without saying whether a penalty is owed. It doesn't track state estimated tax.

## How long to keep records

Generally **three years from the date you file** the return that uses them. Six years if you leave out income that's more than 25% of what your return shows, seven for a bad-debt or worthless-securities claim, and four for employment tax records. Car records are kept for each year of the recovery period. (IRS "How long should I keep records?"; Pub. 463, ch. 5.) Bizlog's delete confirmations say so when you're about to remove a record that's in your Sheet.

## What Bizlog doesn't do

- It doesn't tell you what's deductible. It records what you tell it and says what the IRS asks for.
- It doesn't compute or file anything. The Summary adds up what was logged, with the Schedule C line each category usually lands on, as a pointer for a tax professional.
- It doesn't support actual-expense vehicle deductions (depreciation, a business-use percentage), the standard meal allowance, the 80% DOT rate, cost of goods sold, or anything for employees or other entity types.
- It has no state-tax or non-US rules, including state estimated tax.

## Open questions

Things the sources don't settle, where Bizlog says what it can and leaves the rest to you and your preparer:

1. **Does §274(d) substantiation apply to a local business meal?** After the 2017 tax law removed entertainment from the deductible list, the regulations on business meals (§1.274-12) say that travel meals are subject to §274(d), and are silent on non-travel meals; Pub. 463's proof table (Table 5-1, 2025 edition) lists travel, gifts and transportation, with no row for meals or entertainment. Bizlog asks who a business meal was with anyway, since §1.274-12 makes "provided to a business associate" a condition of the deduction and you'd have to show it.
2. **What counts as "lavish or extravagant"?** The regulation doesn't define it beyond "under the circumstances"; Pub. 463 says a meal isn't disallowed merely because it's expensive or at a deluxe restaurant.
3. **Gig miles between rides and before the first pickup.** The IRS's gig pages don't address waiting or cruising miles, or the drive from home to a first pickup, specifically. Whether those are business miles turns on the commuting rules (for example, whether home is your principal place of business). Many practitioners have views; none of them is the IRS. Bizlog doesn't decide this for you.
4. **Whether the 2026 Form 1099-NEC threshold is exactly $2,000.** The statute (OBBBA §70433) sets it for payments made after 31 December 2025, and the IRS's own FAQ and Form 945 instructions say $2,000; the implementing regulation is still only proposed, and Publication 1099 words the timing differently (tax years beginning after 2025). Bizlog uses $2,000 for 2026 and $600 before.
5. **How the $25 gift limit treats a gift to a group** (a team, a household). Bizlog counts each named recipient separately, as written; whether a name is one "person" is for you and your preparer.

## Sources

- [IRS Publication 463, Travel, Gift, and Car Expenses (2025)](https://www.irs.gov/publications/p463): ch. 1 (travel, away-from-home meals), ch. 2 (meals and entertainment), ch. 4 (car expenses), ch. 5 (recordkeeping, Tables 5-1 and 5-2).
- [Instructions for Schedule C (Form 1040) (2025)](https://www.irs.gov/instructions/i1040sc): lines 9, 10, 24a, 24b, 25; Part IV.
- [IRS standard mileage rates](https://www.irs.gov/tax-professionals/standard-mileage-rates): 2026 rates (IR-2025-128 for January to June, IR-2026-29 for July to December).
- [Treas. Reg. §1.274-12](https://www.law.cornell.edu/cfr/text/26/1.274-12) (business meals) and [§1.274-5](https://www.law.cornell.edu/cfr/text/26/1.274-5) and [§1.274-5T](https://www.law.cornell.edu/cfr/text/26/1.274-5T) (substantiation).
- [IRS Gig Economy Tax Center](https://www.irs.gov/businesses/gig-economy-tax-center).
- [IRS Publication 583, Starting a Business and Keeping Records](https://www.irs.gov/publications/p583).
- [2026 Schedule C (Form 1040)](https://www.irs.gov/pub/irs-pdf/f1040sc.pdf): Part IV, lines 43 to 47b.
- [Am I required to file a Form 1099 or other information return?](https://www.irs.gov/businesses/small-businesses-self-employed/am-i-required-to-file-a-form-1099-or-other-information-return) and the [Form 1099-NEC FAQ](https://www.irs.gov/faqs/small-business-self-employed-other-business/form-1099-nec-independent-contractors/form-1099-nec-independent-contractors).
- [Publication 946, How To Depreciate Property (2025)](https://www.irs.gov/publications/p946) (the MACRS tables, the conventions and the worked examples), the [Instructions for Form 4562](https://www.irs.gov/instructions/i4562), [Rev. Proc. 2025-32](https://www.irs.gov/pub/irs-drop/rp-25-32.pdf) (the 2026 section 179 limits) and [Publication 535](https://www.irs.gov/publications/p535) (start-up costs).
- [Tangible property final regulations](https://www.irs.gov/businesses/small-businesses-self-employed/tangible-property-final-regulations) (the de minimis safe harbor) and [Publication 334](https://www.irs.gov/publications/p334).
- [Simplified option for the home office deduction](https://www.irs.gov/businesses/small-businesses-self-employed/simplified-option-for-home-office-deduction) and [Publication 587](https://www.irs.gov/publications/p587).
- [What to do with Form 1099-K](https://www.irs.gov/businesses/what-to-do-with-form-1099-k).
- [Instructions for Form 2210](https://www.irs.gov/instructions/i2210) (the required annual payment, installments and the no-penalty cases), [Estimated tax](https://www.irs.gov/faqs/estimated-tax), [Underpayment of estimated tax by individuals penalty](https://www.irs.gov/payments/underpayment-of-estimated-tax-by-individuals-penalty), [Manage taxes for your gig work](https://www.irs.gov/businesses/small-businesses-self-employed/manage-taxes-for-your-gig-work), [Recordkeeping](https://www.irs.gov/businesses/small-businesses-self-employed/recordkeeping) and [How long should I keep records?](https://www.irs.gov/businesses/small-businesses-self-employed/how-long-should-i-keep-records).

These were read on the IRS and Cornell LII sites on 12 November 2026 (the estimated-tax safe harbors on 13 November). Where a page was too long to read in one piece, the relevant sections were checked individually; anything that couldn't be confirmed from a primary source is listed under _Open questions_ rather than stated as fact.
