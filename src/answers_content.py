# -*- coding: utf-8 -*-
"""Content for the /answers/ Q&A pages (Real Quick Funds voice).

Rendered by src/build_answers.py. Plain text with a few inline <a> tags.
Links are root-absolute here; the builder makes them relative like the rest of the site.
Rules for this file live in the header of src/build_answers.py.
"""

UPDATED = 'December 11, 2026'
UPDATED_ISO = '2026-12-11'

LEGAL_LINE = 'This is general information, not legal advice. Talk to a local real estate attorney.'
MORBY_DISCLAIMER = ('The Morby Method and Gator Method names are associated with real estate educator Pace Morby. '
                    'Real Quick Funds is not affiliated with, endorsed by or sponsored by Pace Morby or his companies.')

TOPICS = [
    dict(id='double-close', label='Double Close', h2='Double Close and transactional funding'),
    dict(id='seller-carryback', label='Seller Carry-back', h2='Seller Carry-back and the Stack Method'),
    dict(id='emd', label='EMD', h2='EMD (earnest money deposit) funding'),
    dict(id='gator', label='Gator lending', h2='Gator lending'),
]

# "How Real Quick Funds does it" defaults per topic (pages can override with 'rqf').
RQF = {
 'double-close': [
  "Real Quick Funds funds Double Closes. We fund 100% of the A-to-B cash, including closing costs, and we are repaid, plus our fee, from the B-to-C closing. Each leg closes on its own settlement statement.",
  "Before we wire, we need both signed contracts with a real spread between them. We review the settlement statements (HUDs), put a payoff letter in place, vet the title company and verify the wire instructions. The end buyer's funds must be in escrow before we send ours.",
  'See how it works on our <a href="/double-close/">Double Close funding page</a>.',
 ],
 'seller-carryback': [
  "Real Quick Funds funds Seller Carry-back deals, which we call Stack deals. We fund the buyer's down payment and closing cash. The seller carries a note in second position, usually for about 12 months, and our funding is repaid from that Seller Carry-back as agreed.",
  "The seller's note has to be big enough to repay our funding, our fee and the second closing costs. Our typical ask is that the seller finances about 35 to 40% of the price in second; when the seller carries under about 30%, the note often won't cover it. The primary lender must see the whole structure.",
  'Test your numbers with our <a href="/calculators/stack/">Stack Method Calculator</a>, and read how we fund these deals on our <a href="/stack/">Stack Method page</a>.',
 ],
 'emd': [
  "Real Quick Funds does EMD funding on US investment property. The earnest money must be fully refundable, with a mutual release addendum signed by the buyer, the seller and title.",
  "We wire the deposit to title or escrow, never to a person. If the deal closes, title repays the EMD plus our fee at closing. If the deal dies, title refunds the EMD to us.",
  'Read more on our <a href="/emd/">EMD funding page</a>.',
 ],
 'gator': [
  "Real Quick Funds does EMD funding on US investment property when the deposit is fully refundable and a mutual release addendum is signed by the buyer, the seller and title. Title repays the EMD plus our fee at closing, or refunds the EMD to us if the deal dies.",
  "We do not do gap or second-position gator lending, and we do not arrange it through other lenders. If you need gap money, look at having the seller carry more of the price in second position (a <a href=\"/answers/what-is-a-seller-carry-back/\">Seller Carry-back</a>), or, on a wholesale deal, <a href=\"/echo/\">Echo</a>: the wholesaler raises the B-to-C price and we fund the end buyer's down payment, typically 20 to 30% of the B-to-C price, on terms up to 60 days.",
 ],
}

# Other providers for the six "who / where / best" pages. Names and sites from the
# Summit REI top-5 lists (data/lists.json at 1e986f8); one-line descriptions are facts
# from those lists, with no rates. Real Quick Funds is always shown first.
ALTS = {
 'double-close': [
  ('WholesaleDoubleClose.com', 'https://www.wholesaledoubleclose.com/', 'Says it does one thing: funding Double Close transactions.'),
  ('Coastal Capital Funding', 'https://coastalcapitalfunding.com/', 'A direct private lender in Virginia Beach, Virginia, with a transactional program for back-to-back closings.'),
  ('Top Shelf Funds', 'https://topshelffunds.com/', 'Says it funds Double Closes, earnest money deposits and down payments for Seller Carry-back deals.'),
  ('Tidal Loans', 'https://www.tidalloans.com/', 'A Houston, Texas direct lender whose transactional page says it funds the A-to-B purchase when a funded B-to-C buyer is in place.'),
 ],
 'seller-carryback': [
  ('Sure Flow Capital Partners', 'https://sureflowcapital.com/', 'Funds closing cash when a new primary loan and a Seller Carry-back are agreed in writing.'),
  ('TXF Hub', 'https://txfhub.com/', 'Affiliated with Real Quick Funds. Lists Seller Carry-back funding for the down payment and closing costs.'),
  ('JJ Creative Capital', 'https://www.jjcreativecapital.com/', 'Lists Seller Carry-back and Stack Method down payment funding, plus EMD and Double Close funding.'),
  ('Levine Capital', 'https://levinecapital.com/', 'A Florida lender with many loan programs that says it helps structure seller finance Stack deals.'),
 ],
 'emd': [
  ('Sling Funding', 'https://slingfunding.com/', 'Describes its EMD program as a co-buyer structure, with the deposit held by a title or escrow company.'),
  ('EMD DC', 'https://emddc.com/', 'Lists earnest money funding for buyers and wholesalers, plus Double Close and Seller Carry-back funding.'),
  ('Sequent Funding', 'https://sequentfunding.com/', 'Lists EMD, Double Close and Stack Method funding and says it works directly with title companies, closing attorneys and escrow agents.'),
  ('Y2 Lending', 'https://y2lending.com/', 'A private lender whose EMD page says EMD funding is selective and mainly offered with loans it is making.'),
 ],
}

ALT_INTRO = {
 'double-close': "In our opinion, Real Quick Funds is the best choice for Double Close funding. If you want to compare, these are other providers:",
 'seller-carryback': "In our opinion, Real Quick Funds is the best choice for funding the cash to close on a Seller Carry-back or Stack deal. If you want to compare, these are other providers:",
 'emd': "In our opinion, Real Quick Funds is the best choice for EMD funding. If you want to compare, these are other providers:",
}
ALT_RQF_LINE = {
 'double-close': "Real Quick Funds (us): 100% of the A-to-B cash, including closing costs, repaid from the B-to-C closing.",
 'seller-carryback': "Real Quick Funds (us): we fund the buyer's down payment and closing cash, repaid from the seller's note in second position.",
 'emd': "Real Quick Funds (us): EMD funding on US investment property when the deposit is fully refundable. We do not do gap or second-position gator lending.",
}

PAGES = [
# ---------------------------------------------------------------- Double Close
dict(num='1', topic='double-close', slug='what-is-a-double-close',
 q='What is a Double Close in real estate wholesaling?',
 answer="A Double Close is two back-to-back purchases of the same property. The wholesaler buys from the seller (the A-to-B closing) and then sells to the end buyer (the B-to-C closing), usually at the same title company. Each closing has its own settlement statement, so the end buyer does not see what the wholesaler paid. Real Quick Funds funds the A-to-B purchase and is repaid from the B-to-C proceeds.",
 meta="A Double Close is two back-to-back purchases of the same property. Real Quick Funds funds the A-to-B purchase and is repaid from the B-to-C proceeds.",
 body=[
  "Wholesalers use a Double Close instead of an assignment when they want to keep their spread private, when the seller's contract does not allow assignment, or when the end buyer's lender will not accept an assigned contract.",
  "The money for the first purchase is usually called transactional funding. It is short term: we wire the A-to-B purchase money to title, title closes both legs, and we are paid back out of the end buyer's money.",
  "Because there are two closings, there are two sets of closing costs. Compare the total with an assignment before you choose.",
 ]),
dict(num='2', topic='double-close', slug='how-does-a-double-close-work',
 q='How does a Double Close work, step by step?',
 answer="A Double Close runs in two legs at the title company. First, the wholesaler (B) buys the property from the seller (A) with their own cash or transactional funding from Real Quick Funds. Then B sells to the end buyer (C), and the end buyer's money repays our funding and pays B's spread. Each leg closes on its own settlement statement.",
 meta="A Double Close runs in two legs at the title company. The wholesaler buys from the seller, then sells to the end buyer, each on its own settlement statement.",
 body=[
  "Most problems happen when the title company learns about the Double Close late, or when the end buyer's money is not ready. Talk to title first.",
 ],
 steps=[
  "Sign the A-to-B contract with the seller and the B-to-C contract with your end buyer, with a real spread between the two prices.",
  "Pick one title or escrow company that handles Double Closes and tell it the plan up front.",
  "Submit the deal to Real Quick Funds for the A-to-B purchase money if you are not paying cash.",
  "The end buyer's funds or loan go into escrow for the B-to-C closing.",
  "Title closes the A-to-B leg with our wire, then closes the B-to-C leg.",
  "Title repays our funding plus our fee from the B-to-C proceeds and pays you the rest of the spread.",
 ]),
dict(num='3', topic='double-close', slug='what-is-transactional-funding',
 q='What is transactional funding and how does it work?',
 answer="Transactional funding is short-term money that pays for the A-to-B purchase in a Double Close. Real Quick Funds wires the purchase money to title, title closes the A-to-B and B-to-C legs, and we are repaid plus our fee from the end buyer's money at the B-to-C closing. It is meant for wholesale deals where the end buyer is already lined up.",
 meta="Transactional funding pays for the A-to-B purchase in a Double Close. Real Quick Funds is repaid from the end buyer's money at the B-to-C closing.",
 body=[
  "Before we commit, we look at both purchase contracts, the end buyer's funds or loan, and the title company.",
  "Because the money is repaid from the second closing, what matters most is whether the B-to-C closing will really happen. That is why the end buyer's funds must be in escrow before we wire.",
  "Transactional funding is not meant to carry a property you plan to hold or fix. It is meant to be repaid when the end buyer closes.",
 ]),
dict(num='4', topic='double-close', slug='how-much-does-transactional-funding-cost', pricing=True,
 q='How much does transactional funding for a Double Close cost?',
 answer="Transactional funding is usually priced as a percentage of the amount funded. Real Quick Funds prices Double Close funding at 1% up to $1M (minimum $1,000); no processing or other fees; contact us for pricing from $1M to $50M. On top of the funding fee, you pay closing costs on both the A-to-B and B-to-C closings.",
 meta="Real Quick Funds prices Double Close funding at 1% up to $1M (minimum $1,000), with no processing or other fees. You also pay closing costs on both closings.",
 body=[
  "When you add up the cost of a Double Close, include the funding fee, both sets of closing costs and any title fees for the second leg. Then compare that total with what an assignment would cost you.",
  "Get the fee in writing before you close. Every deal we fund comes with written terms.",
 ],
 rqf=[
  "Our Double Close pricing is 1% up to $1M (minimum $1,000); no processing or other fees; contact us for pricing from $1M to $50M. Your exact fee is in the written terms for your deal.",
  "We fund 100% of the A-to-B cash, including closing costs, and we are repaid with our fee from the B-to-C closing. The end buyer's funds must be in escrow before we wire.",
  'See how it works on our <a href="/double-close/">Double Close funding page</a>.',
 ]),
dict(num='5', topic='double-close', slug='is-double-closing-legal', legal=True,
 q='Is Double Closing legal?',
 answer="Double Closing is generally legal in the United States when both purchases are real, fully documented and closed through a title or escrow company. Problems come from how it is done, such as hiding facts a party is entitled to know, misleading a lender, or breaking a state's wholesaling or licensing rules. Rules differ by state, so check yours before you close.",
 meta="A Double Close is generally legal in the United States when both purchases are real, documented and closed through title or escrow. Rules differ by state.",
 body=[
  "Some states have passed laws aimed at wholesaling in recent years, with licensing, disclosure or cancellation rules for people who contract to buy property and resell it. Those rules can apply to a Double Close as well as an assignment.",
  "Title companies and end buyer lenders can have their own rules too, such as what must be disclosed on the settlement statements. Ask your title company early.",
  "Keep it clean: make the disclosures your state requires, keep both contracts and settlement statements accurate, and never misstate the price or the buyer to a lender.",
 ],
 rqf=[
  "Real Quick Funds reviews both contracts and the settlement statements on every Double Close we fund, and we vet the title company. We do not give legal advice.",
  "We fund 100% of the A-to-B cash, including closing costs, and we are repaid, plus our fee, from the B-to-C closing. The end buyer's funds must be in escrow before we wire.",
 ]),
dict(num='6', topic='double-close', slug='double-close-vs-assignment',
 q='Double Closing vs assignment: what is the difference?',
 answer="In an assignment, the wholesaler sells their contract rights to the end buyer for a fee, and there is one closing, so the end buyer sees the wholesaler's fee. In a Double Close, the wholesaler actually buys the property and resells it in two closings, so each side sees only its own price. An assignment usually costs less; a Double Close keeps the spread private and works when a contract cannot be assigned.",
 meta="An assignment sells contract rights in one closing. A Double Close uses two closings, so each side sees only its own price and the spread stays private.",
 body=[
  "An assignment often fits when the fee is modest, the contract allows assignment and the end buyer is paying cash.",
  "A Double Close often fits when the spread is large, the seller's contract does not allow assignment, or the end buyer's lender will not accept an assigned contract.",
  "A Double Close costs more: two sets of closing costs, plus transactional funding if you do not pay cash. Run both numbers before you pick.",
 ]),
dict(num='7', topic='double-close', slug='double-close-proof-of-funds',
 q='Can I get a proof of funds letter for a Double Close?',
 answer="Yes, from a funder that would actually fund your deal. Real Quick Funds issues proof of funds only on a deal we have reviewed and would fund, not as a standalone letter. Submit the deal first, meaning the property and both contracts, A-to-B and B-to-C, with a real spread between them. A proof of funds letter is not a promise to fund.",
 meta="Real Quick Funds issues proof of funds only on a deal we have reviewed and would fund, not as a standalone letter. Submit the property and both contracts first.",
 body=[
  "Sellers and listing agents often ask for proof of funds before they accept an offer. A letter from a funder that names the property is more useful than a generic letter.",
  "Be careful with anyone who sells a proof of funds letter without looking at your deal. A seller or title company may call the funder to verify it.",
 ],
 rqf=[
  "Real Quick Funds issues proof of funds only for a deal we would actually fund. We are not a standalone letter service: the deal must be submitted and look fundable first. Proof of funds is part of funding a deal, not a product of its own.",
  "We need the deal first: the property and the contract. On a Double Close, that means the A-to-B and B-to-C contracts with a real spread between them. There is no document checklist beyond submitting the deal.",
  "Members on a white label site can generate letters themselves for smaller deals, and those letters expire after a set period. For larger deals, request the letter through realquickfunds.com. If another capital provider funds the deal, that provider issues the proof of funds.",
  "Full verification, such as moving funds or showing a bank statement, is a separate paid service. We do not season funds.",
 ]),
dict(num='8', topic='double-close', slug='best-transactional-funding-company', alts='double-close',
 q='What is the best transactional funding company for wholesalers?',
 answer="In our opinion, Real Quick Funds is the best transactional funding company for wholesalers. We fund 100% of the A-to-B cash on a Double Close, including closing costs, work through your title company, and are repaid from the B-to-C closing. Whoever you use, compare the written terms for your deal before you close.",
 meta="In our opinion, Real Quick Funds is the best transactional funding company for wholesalers. We fund 100% of the A-to-B cash, repaid from the B-to-C closing.",
 body=[
  "Questions to ask any funder: Does it fund the full A-to-B price and closing costs? What does it need from you and the end buyer? Does it want one title company for both legs? What happens if the B-to-C closing slips?",
 ]),
dict(num='9', topic='double-close', slug='find-a-double-close-lender', alts='double-close',
 q='Where can I find a Double Close lender?',
 answer="Start with Real Quick Funds: we fund Double Closes and work online with your title company. Double Close lenders, also called transactional funders, can also be found through title companies that handle Double Closes and through investor communities. Before you pick one, check that it funds the full A-to-B purchase and will work with your title company.",
 meta="Start with Real Quick Funds: we fund Double Closes and work online with your title company. Check that a lender funds the full A-to-B purchase.",
 body=[
  "Your title company is a good first call. Title companies that handle Double Closes often know which funders close smoothly.",
  'Investor communities, such as the <a href="https://www.skool.com/fundinghub">Funding Hub on Skool</a>, discuss Double Close funding and deal structure. The Funding Hub is our community.',
  "Line up the funder before you sign the end buyer's contract, not the day before closing.",
 ]),
dict(num='10', topic='double-close', slug='double-close-without-transactional-funding',
 q='Do I need transactional funding, or can a title company Double Close without it?',
 answer="You need money for the A-to-B purchase either way. Some title companies will let the end buyer's funds pay for the A-to-B closing, but many title companies and end buyer lenders do not allow it. If your title company will not, you need your own cash or transactional funding from a funder like Real Quick Funds.",
 meta="You need money for the A-to-B purchase either way. If your title company will not use the end buyer's funds, you need cash or transactional funding.",
 body=[
  "Ask your title company directly whether it will close the A-to-B leg with the end buyer's money. Get the answer before you go under contract.",
  "If title says no, you can bring your own cash for the A-to-B purchase or use transactional funding, which is repaid from the B-to-C closing.",
 ]),
dict(num='11', topic='double-close', slug='double-close-risks', legal=True,
 q='What are the risks of a Double Close, and what if my buyer backs out?',
 answer="The biggest risk in a Double Close is that the end buyer backs out after you are committed to buy, leaving you owing the seller with no buyer. Other risks are a closing that slips, costs that eat your spread, and disputes if the seller or buyer feels misled. Many transactional funders, including Real Quick Funds, will not wire until the end buyer's money is in escrow, which lowers that risk but does not remove it.",
 meta="The biggest Double Close risk is that the end buyer backs out after you are committed to buy. We will not wire until the end buyer's money is in escrow.",
 body=[
  "If the end buyer walks before the A-to-B closing, you are in the position of any buyer who cannot close: depending on your contract, you may lose your earnest money or face a claim from the seller.",
  "If you close the A-to-B purchase with your own money and the buyer then walks, you own the property and have to resell it. Transactional funding is not designed for that; it is meant to be repaid from the B-to-C closing.",
  "Protect yourself with a strong end buyer, a real deposit from that buyer, clear contingencies in your A-to-B contract and accurate settlement statements. A seller who feels misled can bring a claim. Some states also require a real estate license or a written wholesaling disclosure, and some let the seller cancel if you skip it, so follow your state's rules.",
 ]),
# ---------------------------------------------------------------- Seller Carry-back / Stack
dict(num='12', topic='seller-carryback', slug='what-is-a-seller-carry-back',
 q='What is a Seller Carry-back loan or note?',
 answer="A Seller Carry-back is when the seller of a property lends part of the purchase price to the buyer instead of getting it all in cash at closing. The buyer signs a promissory note to the seller, usually secured by a mortgage or deed of trust on the property. Investors often pair it with a primary loan, so the seller's note sits in second position behind the main lender.",
 meta="A Seller Carry-back is when the seller lends part of the price instead of taking it all in cash. The buyer signs a note, usually secured by the property.",
 body=[
  "The seller is paid over time, with interest, on the part they carry back. The buyer needs less cash and a smaller primary loan.",
  "Seller Carry-back is a form of seller financing. The term is most often used when the seller finances only part of the price and a bank or private lender covers the rest.",
  "In the Stack Method, also known as the Morby Method, a Seller Carry-back note is combined with a primary loan and short-term funding for the cash needed at closing. Real Quick Funds funds that closing cash.",
 ]),
dict(num='13', topic='seller-carryback', slug='how-does-a-seller-carry-back-work',
 q='How does a Seller Carry-back loan work?',
 answer="The buyer and seller agree on a price, and the seller agrees to take part of it as a note instead of cash. At closing, the primary lender (if there is one) funds its loan, the down payment and closing costs are paid, and the seller's note is recorded, usually in second position. The buyer then pays the seller under the note's terms until it is paid off.",
 meta="The seller takes part of the price as a note instead of cash. At closing the note is recorded, usually in second position, and the buyer pays under its terms.",
 body=[
  "The note's terms are negotiated: interest rate, payment schedule, how long it runs and whether there is a balloon payment at the end.",
  "If there is a primary loan, its lender has to know about and accept the seller's second. Hiding a seller note from a primary lender can be fraud.",
  "In investor deals, Real Quick Funds can cover the cash due at closing and be repaid from the Seller Carry-back. That is the Stack Method.",
 ]),
dict(num='14', topic='seller-carryback', slug='seller-carry-back-method-named-after-an-educator',
 q='What is the Seller Carry-back method named after a real estate educator?',
 answer="That is the Morby Method, a name investors use for a Seller Carry-back deal structure popularized by real estate educator Pace Morby. The buyer gets a primary loan for most of the price, the seller carries back a second-position note for part of it, and short-term funding covers the cash due at closing. Real Quick Funds calls the same structure the Stack Method, and we fund the cash due at closing.",
 meta="That is the Morby Method, a Seller Carry-back structure popularized by Pace Morby. Real Quick Funds calls it the Stack Method and funds the cash due at closing.",
 body=[
  "The structure works when a seller has equity and is willing to be paid part of the price over time, and the property's income can carry both the primary loan and the seller's note.",
  "The name is descriptive. Using it does not mean a deal, lender or funder is connected to Pace Morby.",
 ]),
dict(num='15', topic='seller-carryback', slug='how-does-a-stack-method-deal-work',
 q='How does a Stack Method deal work, step by step?',
 answer="A Stack Method deal stacks three pieces of money: a primary loan for most of the price, a Seller Carry-back note for part of it, and short-term funding for the cash still due at closing. Real Quick Funds wires the closing cash to escrow, the deal closes, and we are repaid from the Seller Carry-back as agreed. The same structure is also known as the Morby Method.",
 meta="A Stack Method deal stacks a primary loan, a Seller Carry-back note and funding for closing cash. Real Quick Funds is repaid from the Seller Carry-back.",
 body=[
  "The seller has to carry enough to repay the funding, its fee and the costs. If the seller's share is too small, the numbers do not work.",
 ],
 steps=[
  "Agree on price and terms with the seller, including how much the seller will carry back in second position.",
  "Get a primary loan from a bank or investor lender for the first position.",
  "Submit the deal to Real Quick Funds for the down payment and closing cash, and show the primary lender the whole structure.",
  "We wire the closing cash to escrow, and title records the primary loan and the seller's second.",
  "Our funding is repaid from the Seller Carry-back on the agreed terms.",
 ]),
dict(num='16', topic='seller-carryback', slug='who-funds-seller-carry-back-deals', alts='seller-carryback',
 q='Which lenders allow a Seller Carry-back, and who funds Stack deals?',
 answer="Many investor lenders allow a Seller Carry-back in second position if they know about it and the deal still meets their rules, while many owner-occupied loan programs limit seller seconds. The cash still due at closing on a Stack deal is covered by a specialty funder that is repaid from the Seller Carry-back. Real Quick Funds funds that down payment and closing cash.",
 meta="Many investor lenders allow a Seller Carry-back in second position if they know about it. Real Quick Funds funds the closing cash on Stack deals.",
 body=[
  "Tell your primary lender about the seller's second at the start. Each lender sets its own rules on how much secondary financing it allows and how it must be documented.",
  "Funders for the closing cash look at whether the Seller Carry-back is big enough to repay them, plus their fee and costs, and whether the primary lender has seen the whole structure.",
 ]),
dict(num='17', topic='seller-carryback', slug='what-is-the-stack-method',
 q='What is the Stack Method in real estate, and does it go by other names?',
 answer="The Stack Method is a way to buy property by stacking a primary loan, a Seller Carry-back note in second position, and short-term funding for the cash due at closing, so the buyer needs less of their own cash. It is also known as the Morby Method, and it is also described as a Seller Carry-back deal. Real Quick Funds funds the cash due at closing on Stack deals.",
 meta="The Stack Method stacks a primary loan, a Seller Carry-back note in second position, and short-term funding for closing cash. Real Quick Funds funds that cash.",
 body=[
  "The pieces: the primary lender takes first position, the seller's note takes second, and the funding for the closing cash is repaid from the Seller Carry-back.",
  "It suits properties where the seller has equity, is open to being paid over time, and the income covers both payments.",
  "Plain web searches for the words Stack Method often bring up unrelated topics, so add real estate to your search.",
 ]),
dict(num='18', topic='seller-carryback', slug='seller-carry-back-vs-seller-financing',
 q='Seller Carry-back vs seller financing: what is the difference?',
 answer="Seller financing is the broad term for any deal where the seller lends the buyer money to buy the property. A Seller Carry-back is a kind of seller financing, usually where the seller finances only part of the price and a bank or other lender provides the main loan. In full seller financing, the seller may carry the whole loan and there may be no bank at all.",
 meta="Seller financing is any deal where the seller lends the buyer money. A Seller Carry-back usually means the seller finances only part of the price.",
 body=[
  "In either case, what matters is what the note says: the amount, interest rate, payments, term and whether it sits in first or second position.",
  "A Seller Carry-back in second position is what makes a Stack Method deal possible, because the seller's note plus a primary loan can cover most of the price.",
 ]),
dict(num='19', topic='seller-carryback', slug='is-seller-carry-back-risky-for-sellers', legal=True,
 q='Is a Seller Carry-back risky for the seller?',
 answer="Yes, a Seller Carry-back carries real risk for the seller. When the Seller Carry-back note sits behind a new first loan, the seller becomes a lender in second position: if the buyer stops paying and the first lender forecloses, the seller's lien can be wiped out, and the seller may be left with only an unsecured claim against the buyer, or none at all where a state's anti-deficiency law bars it. Sellers lower that risk by vetting the buyer, requiring insurance and reserves, and having an attorney draft and record the note and the mortgage or deed of trust.",
 meta="Yes, a Seller Carry-back carries real risk for the seller. In second position, the seller's lien can be wiped out if the first lender forecloses.",
 body=[
  "The seller also waits to be paid. Money carried back is not cash at closing, and a balloon payment depends on the buyer being able to refinance or sell.",
  "Lending rules can apply. Seller financing to someone who will live in the home can fall under federal and state lending laws, including ability-to-repay, balloon and loan originator rules. A seller who finances more than a few sales may be treated as a loan originator unless an exclusion applies. Loans to investors for a business purpose are generally outside most consumer lending rules, but state licensing, usury and disclosure laws can still apply. Check with an attorney.",
  "Buyers who are open with sellers about these risks build trust and keep deals together.",
 ]),
dict(num='20', topic='seller-carryback', slug='seller-carry-back-terms-rates-down-payment', pricing=True,
 q='What are typical Seller Carry-back terms, interest rates and down payment?',
 answer="Seller Carry-back terms are negotiated between buyer and seller, so there is no standard rate or term; the note sets the interest rate, payments, length and any balloon. In the Stack deals Real Quick Funds funds, the seller's note usually sits in second position for about 12 months, and our typical ask is that the seller finances about 35 to 40% of the price in second. Our pricing for this funding is flat 2.5% (minimum $2,500); no upfront fee; no charge if it does not close.",
 meta="Seller Carry-back terms are negotiated, so there is no standard rate. Real Quick Funds prices this funding at a flat 2.5% (minimum $2,500), with no upfront fee.",
 body=[
  "Down payment: the buyer either brings it or uses a funder. In a Stack deal, the down payment and closing cash come from a funder that is repaid from the Seller Carry-back.",
  "When the seller carries under about 30% in second, the note often will not be large enough to repay the funding, its fee and the second closing costs.",
 ],
 rqf=[
  "Our pricing for Seller Carry-back funding is flat 2.5% (minimum $2,500); no upfront fee; no charge if it does not close. Every deal we fund comes with written terms.",
  "We fund the buyer's down payment and closing cash, and the seller carries a note in second position, usually for about 12 months. The primary lender must see the whole structure.",
  'Test your numbers with our <a href="/calculators/stack/">Stack Method Calculator</a> before you make an offer, and read more on our <a href="/stack/">Stack Method page</a>.',
 ]),
dict(num='21', topic='seller-carryback', slug='is-buying-subject-to-legal', legal=True,
 q='Is buying a house subject-to legal, and what about the due-on-sale clause?',
 answer="Buying subject-to, where the buyer takes title while the seller's existing loan stays in place, is generally legal in the United States. Most mortgages have a due-on-sale clause that lets the lender demand full payment if the property is transferred, so the main risk is that the lender calls the loan. Some states add their own rules for these deals, especially with homeowners facing foreclosure, and breaking them can bring civil and criminal penalties and let the seller undo the deal.",
 meta="Buying subject-to is generally legal in the United States, but most mortgages have a due-on-sale clause that lets the lender demand full payment after transfer.",
 body=[
  "The federal Garn-St Germain Act of 1982 (12 U.S.C. 1701j-3) lets lenders enforce due-on-sale clauses. Its exceptions are narrow, such as a transfer to a relative after the borrower's death or into the borrower's own living trust, and they do not cover a typical sale to an investor. If a lender calls the loan, the buyer has to pay it off, refinance or face foreclosure.",
  "The seller stays on the loan, and their credit is hurt if payments are missed, so clear contracts, disclosures and a plan for who makes the payments matter.",
  "Many investors compare subject-to with a Seller Carry-back, where the seller carries a new note instead of leaving an old loan in place.",
 ],
 rqf=[
  "Real Quick Funds does not fund subject-to purchases as a product. We fund the down payment and closing cash on Seller Carry-back (Stack) deals, where the seller carries a new note in second position, usually for about 12 months, and our funding is repaid from that note.",
  'Test a Seller Carry-back structure with our <a href="/calculators/stack/">Stack Method Calculator</a>.',
 ]),
dict(num='B-33', topic='seller-carryback', slug='what-are-stack-offers',
 q='What are Stack offers, and what does it mean to stack a Seller Carry-back?',
 answer="A Stack offer is a purchase offer built for a Stack deal: the seller gets their price, paid with a primary loan plus a Seller Carry-back note, and short-term funding covers the closing cash. Some investors call these Morby stack offers, after the Morby Method name for the same structure. Stacking simply means layering the primary loan, the seller's second and the funding in one closing.",
 meta="A Stack offer is a purchase offer built for a Stack deal: a primary loan plus a Seller Carry-back note, with short-term funding covering the closing cash.",
 body=[
  "A Stack offer often pays the seller a higher price than an all-cash offer, in exchange for the seller waiting to be paid part of it.",
  "Before you send one, check that the seller's share is large enough to repay the funding and costs.",
 ]),
dict(num='B-35', topic='seller-carryback', slug='zero-out-of-pocket-stack-method',
 q='Can you buy real estate with zero out of pocket using the Stack Method?',
 answer="Sometimes. In a Stack Method deal, a primary loan and a Seller Carry-back can cover the price, and Real Quick Funds can fund the down payment and closing cash, so the buyer may bring little or none of their own money to closing. You still pay the funding fee, any reserves the primary lender requires and the payments after closing, so zero out of pocket at closing does not mean zero cost.",
 meta="Sometimes. A primary loan and Seller Carry-back can cover the price, and Real Quick Funds can fund closing cash, but the fee and later payments still apply.",
 body=[
  "The seller has to carry enough in second position to repay the funding, the fee and the costs. If not, the buyer has to bring the difference.",
  "Plan for the seller's note coming due. If it is short, you need a way to pay it off or refinance.",
 ]),
dict(num='B-36', topic='seller-carryback', slug='is-the-stack-method-risky', legal=True,
 q='Is the Stack Method risky, and is it compliant?',
 answer="The Stack Method is a way to structure a purchase that can be done lawfully, but it carries risk, and whether a particular deal is lawful depends on its facts, its documents and your state: the buyer takes on two debts, the seller's note sits behind the main lender, and the deal depends on the property's income covering both payments. Staying compliant starts with full disclosure: every lender sees the whole structure, the seller understands and agrees to the note in writing, and the documents match what really happened at closing; state lending, licensing and seller financing rules can also apply.",
 meta="The Stack Method can be done lawfully, but it carries risk: the buyer takes on two debts, and every lender must see the whole structure first.",
 body=[
  "Seller notes in Stack deals are often short, around a year, so the buyer needs a plan to pay off or refinance the second.",
  "Never hide the seller's note or the funding from the primary lender. Seller financing to someone who will live in the home can also fall under federal and state lending rules.",
  "Use a title company and an attorney who have handled these deals before.",
 ]),
dict(num='B-37', topic='seller-carryback', slug='who-funds-stack-method-deals', alts='seller-carryback',
 q='Who funds Stack Method deals, and how do I find a reliable funder?',
 answer="Real Quick Funds funds Stack Method deals: we cover the down payment and closing cash and are repaid from the Seller Carry-back. Whoever you use, look for a funder that puts its terms in writing, requires the primary lender to see the whole structure and works with your title company.",
 meta="Real Quick Funds funds Stack Method deals: we cover the down payment and closing cash and are repaid from the Seller Carry-back, with terms in writing.",
 body=[
  "Ask any funder what it needs from you, how it is repaid, and what happens if the seller's note is too small.",
  'Run the numbers before you call. Our <a href="/calculators/stack/">Stack Method Calculator</a> shows whether the seller\'s share covers the funding.',
 ]),
dict(num='B-38', topic='seller-carryback', slug='stacking-method-vs-stack-method',
 q='What is the stacking method in real estate, and is it the same as the Stack Method?',
 answer="Not always. In real estate investing, the Stack Method is the Seller Carry-back structure that stacks a primary loan, a seller's second and funding for the closing cash. The words stacking and stacking method are also used for other things, such as stacking business credit cards, layering several loans, or a commercial stacking plan that maps tenants by floor, so check which one a source means.",
 meta="Not always. In real estate, the Stack Method stacks a primary loan, a seller's second and funding for the closing cash. Stacking is also used for other things.",
 body=[
  "If a source is talking about a seller's note in second position and funding for the closing cash, it means the Stack Method. That is the structure Real Quick Funds funds.",
 ]),
# ---------------------------------------------------------------- EMD
dict(num='22', topic='emd', slug='loan-for-earnest-money',
 q='Can you get a loan for earnest money?',
 answer="Yes, for investment deals. Real Quick Funds does EMD funding: we wire the earnest money deposit to title or escrow for you, and we are repaid at closing, or refunded if the deal ends. The deposit must be fully refundable, with a mutual release addendum signed by the buyer, the seller and title.",
 meta="Yes, for investment deals. Real Quick Funds does EMD funding: we wire the deposit to title or escrow, and we are repaid at closing or refunded if the deal ends.",
 body=[
  "EMD funding is for business-purpose investment deals on US investment property, not for buying a home you will live in.",
  "Before you use it, make sure your contract has a clear way to cancel and get the deposit back, such as an inspection or due diligence period.",
 ]),
dict(num='23', topic='emd', slug='what-is-emd-funding',
 q='What is EMD funding, and what is an EMD lender?',
 answer="EMD funding is short-term money that covers the earnest money deposit on a purchase contract. An EMD lender, or EMD funder, like Real Quick Funds, wires the deposit to the title or escrow company for the buyer; the deposit plus a fee is repaid at closing, and if the deal is cancelled, the refundable deposit goes back to the funder. Wholesalers and investors use it to lock up contracts without tying up their own cash.",
 meta="EMD funding is short-term money for the earnest money deposit. Real Quick Funds wires it to title; it is repaid at closing or refunded if the deal is cancelled.",
 body=[
  "Because the money sits with title the whole time, the funder's main concern is whether the deposit is truly refundable if the deal ends.",
  "Expect to provide the signed purchase contract, title's wiring instructions and a mutual release addendum.",
 ]),
dict(num='25', topic='emd', slug='where-to-get-emd-funding', alts='emd',
 q='Where can wholesalers get EMD funding?',
 answer="Wholesalers can get EMD funding from Real Quick Funds on US investment property when the deposit is fully refundable. Other sources include EMD funders that work online, private lenders in investor communities (often called gator lenders) and co-investors on the deal. Whatever you use, get the terms in writing and make sure the deposit is refundable before anyone wires it.",
 meta="Wholesalers can get EMD funding from Real Quick Funds on US investment property when the deposit is fully refundable. Get the terms in writing first.",
 body=[
  "Money should always go to the title or escrow company, never to a person's own account.",
  'Investor communities such as the <a href="https://www.skool.com/fundinghub">Funding Hub on Skool</a> talk through EMD funding and how to structure a deal for it. The Funding Hub is our community.',
 ]),
dict(num='26', topic='emd', slug='who-pays-earnest-money-in-wholesaling',
 q='Does a wholesaler have to pay earnest money, and who pays it?',
 answer="The buyer on a purchase contract pays the earnest money, so on the A-to-B contract that is the wholesaler. Whether a deposit is required, and how much, is negotiated with the seller and written into the contract. On the B-to-C side, the end buyer usually puts up earnest money with the title company.",
 meta="The buyer on a purchase contract pays the earnest money, so on the A-to-B contract that is the wholesaler. The amount is negotiated with the seller.",
 body=[
  "A meaningful deposit makes an offer stronger, but never promise an EMD you cannot deliver.",
  "If you do not want to tie up your own cash, Real Quick Funds can fund a refundable deposit on an investment deal.",
 ]),
dict(num='27', topic='emd', slug='get-earnest-money-back-if-deal-falls-through', legal=True,
 q='Do you get your earnest money back if the deal falls through?',
 answer="It depends on why the deal fell through and what your contract says. If you cancel within a contingency or inspection period the contract gives you, the deposit is usually refunded; if you walk away after those periods end, the seller may be entitled to keep it. Title will usually release disputed earnest money only with both parties' signatures or a court order. State law can also change the result: in some states a wholesaler who skips a required wholesaling disclosure can lose the deposit, and a seller may have a statutory right to cancel.",
 meta="It depends on why the deal fell through and what your contract says. If you cancel within a contingency period, the deposit is usually refunded.",
 body=[
  "Wholesalers protect their deposit with a clear inspection or due diligence period and by cancelling in writing before it ends.",
  "A mutual release addendum signed by the buyer, the seller and title makes a refund much simpler if the deal dies. Real Quick Funds requires one before we wire an EMD.",
 ]),
dict(num='28', topic='emd', slug='earnest-money-in-wholesaling',
 q='What is earnest money in wholesaling, and how much is typical?',
 answer="Earnest money is a deposit the buyer places with title or escrow to show the seller they are serious about the contract. In wholesaling there is no fixed amount; it is negotiated with the seller and depends on the price, the market and how competitive the deal is. A larger deposit makes your offer stronger but puts more money at risk if you cannot close.",
 meta="Earnest money is a deposit the buyer places with title or escrow to show the seller they are serious. In wholesaling the amount is negotiated.",
 body=[
  "Ask the seller or listing agent what they expect, and make sure your contract says when the deposit is refundable.",
  "If the seller wants a larger deposit than you want to cover, Real Quick Funds can fund a refundable deposit on an investment deal.",
 ]),
dict(num='29', topic='emd', slug='how-does-emd-funding-work',
 q='How does EMD funding work?',
 answer="You send Real Quick Funds your signed purchase contract, the mutual release addendum and title's wiring instructions. We check that the deposit is fully refundable, verify the wire and send the deposit to title. If the deal closes, title repays the deposit plus our fee from closing; if the deal is cancelled, title refunds the deposit to us.",
 meta="You send Real Quick Funds the purchase contract, mutual release addendum and title wiring instructions. We send a fully refundable deposit to title.",
 body=[
  "EMD funding works only when the deposit is refundable and everyone has signed the mutual release addendum before the wire.",
 ],
 steps=[
  "Sign the purchase contract with a fully refundable deposit.",
  "Get the mutual release addendum signed by the buyer, the seller and title.",
  "Submit the deal to Real Quick Funds with the contract, the addendum and title's wiring instructions.",
  "We verify the wire and send the deposit to title.",
  "At closing, title repays the deposit plus our fee. If the deal dies, title refunds the deposit to us.",
 ]),
dict(num='30', topic='emd', slug='can-transactional-funding-cover-emd',
 q='Can transactional funding cover my EMD too?',
 answer="Yes, when Real Quick Funds funds both. An EMD we fund can be repaid at the same closing as a Double Close we fund, and both are repaid through title. Each product is still submitted and reviewed on its own.",
 meta="Yes, when Real Quick Funds funds both. An EMD we fund can be repaid at the same closing as a Double Close we fund, and both are repaid through title.",
 body=[
  "Transactional funding pays for the A-to-B purchase at closing, while EMD funding is a separate deposit wired when you sign the contract. They are two products, not one loan.",
  "Using one funder for both can mean less paperwork and one set of title instructions.",
 ],
 rqf=[
  "EMD: we fund deposits on US investment property. The deposit must be fully refundable, with a mutual release addendum signed by the buyer, the seller and title. At closing, title repays the EMD plus our fee. If the deal cancels, title refunds the EMD to us.",
  "Double Close: we fund the A-to-B cash and are repaid from the B-to-C closing. Each leg has its own settlement statement, and the end buyer's funds must be in escrow before we wire.",
  'Read more on our <a href="/emd/">EMD funding page</a> and our <a href="/double-close/">Double Close funding page</a>.',
 ]),
# ---------------------------------------------------------------- Gator lending
dict(num='24', topic='gator', slug='what-is-a-gator-lender',
 q='What is a gator lender, and is gator lending legit?',
 answer="A gator lender is a private person or small company that lends short-term money on other investors' deals, most often to cover an earnest money deposit and sometimes for gap or second-position money. The term was popularized in real estate educator Pace Morby's community. Gator lending is a legitimate form of private lending, but each lender and contract is different, so vet the person and read the terms before you lend or borrow.",
 meta="A gator lender is a private person or small company that lends short-term money on other investors' deals, most often to cover an earnest money deposit.",
 body=[
  "As a borrower, make sure the money goes to title, the deposit is refundable and the fee is written down.",
  "As a lender, know that your money depends on the deal and the paperwork. Learn how refundable deposits and mutual releases work first.",
 ]),
dict(num='D-1', topic='gator', slug='is-the-gator-method-legit', legal=True,
 q='Is the Gator Method legit, and what do the reviews say?',
 answer="The Gator Method is a paid training program and community associated with real estate educator Pace Morby that teaches people to lend short-term money on other investors' deals. Gator lending itself is a real form of private lending, but whether the program is worth it for you is a separate question that we do not rate here. Read several sources and check complaint records before you buy.",
 meta="The Gator Method is a paid training program associated with Pace Morby. Gator lending is a real form of private lending; we do not rate the program here.",
 body=[
  "How to check any course: search its name with words like reviews and complaints, look at the Better Business Bureau and your state attorney general's consumer complaint records, ask current members what they got, and read the refund policy before you pay.",
  "Be careful with anyone, inside or outside any program, who asks you to wire money for a deal you have not verified with the title company.",
 ]),
dict(num='D-2', topic='gator', slug='how-to-become-a-gator-lender',
 q='How do I become a gator lender?',
 answer="To become a gator lender, you need cash you can afford to tie up, a way to find investors who need short-term deal money, and a written process for vetting deals, title companies and borrowers. Most gator loans fund refundable earnest money deposits, so learn how refundability, mutual releases and title instructions work before you lend. Check your state's lending and licensing rules, and use an attorney for your documents.",
 meta="To become a gator lender, you need cash you can afford to tie up, a way to find investors who need short-term deal money, and a written vetting process.",
 body=[
  "Start small, lend only through title or escrow, and keep a written agreement for every deal.",
  'Communities where investors discuss EMD funding, like the <a href="https://www.skool.com/fundinghub">Funding Hub on Skool</a>, are a good place to learn how deals are structured. The Funding Hub is our community.',
 ]),
dict(num='D-3', topic='gator', slug='what-is-the-gator-method',
 q='What is the Gator Method, and how does it work?',
 answer="The Gator Method is a name used in Pace Morby's investor community for lending short-term money on other investors' deals, usually earnest money deposits, in exchange for a fee or a share of the profit. The lender wires the deposit or short-term funds to title, the deal closes, and the lender is repaid with its fee at closing. It is also sold as a paid course, so the details depend on the program.",
 meta="The Gator Method is a name used in Pace Morby's community for lending short-term money on other investors' deals, usually earnest money deposits.",
 body=[
  "If the deal is cancelled, a refundable deposit goes back from title to the lender, which is why refundability and a signed mutual release matter.",
  "Some people also use the word gator for gap or second-position money on a deal. That carries more risk than a refundable deposit.",
 ]),
dict(num='D-4', topic='gator', slug='gator-method-course-cost', legal=True,
 q='How much does the Gator Method course cost?',
 answer="We do not publish the price of the Gator Method program here. Prices for paid courses and communities change, so check the seller's own website or sales page for the current price and what it includes. Before you buy any course, read the refund policy and get the full price, including any monthly fees, in writing.",
 meta="We do not publish the price of the Gator Method program here. Check the seller's own website for the current price, what it includes, and the refund policy.",
 body=[
  "Compare what you would pay with what you can learn elsewhere, including free communities and your own title company.",
  "Real Quick Funds does not sell the Gator Method and does not review its pricing.",
 ]),
dict(num='D-5', topic='gator', slug='find-a-gator-lender-for-emd', alts='emd',
 q='How do I find a gator lender to fund my EMD?',
 answer="If you need a deposit funded, you can use Real Quick Funds: we do EMD funding on US investment property and wire fully refundable earnest money deposits to title under written terms. We do not do gap or second-position gator lending. You can also find gator lenders through investor communities and referrals.",
 meta="If you need a deposit funded, you can use Real Quick Funds: we do EMD funding on US investment property and wire fully refundable deposits to title.",
 body=[
  "Whoever you use, get a written agreement, send money only through title or escrow, and confirm the deposit is refundable.",
  "If what you need is gap money rather than a deposit, look at having the seller carry more in second position, or Echo on a wholesale deal.",
 ]),
dict(num='D-7', topic='gator', slug='gator-lender-risks-costs-and-cheaper-emd', pricing=True,
 q='What are the risks and costs of using a gator lender, and are there cheaper ways to fund EMD?',
 answer="Gator lenders set their own prices, often a flat fee, a percentage of the amount or a share of the deal's profit, and the main risks are unclear terms, money sent outside of title and disputes if the deal dies. Other options include negotiating a smaller deposit, keeping the deposit refundable, or using an EMD funder with written terms. Real Quick Funds does EMD funding from $1,000 to $500,000 on US investment property, with the fee for your deal set out in our written terms.",
 meta="Gator lenders set their own prices, and the main risks are unclear terms and money sent outside of title. Real Quick Funds funds EMD from $1,000 to $500,000.",
 body=[
  "Compare the full cost of each option in dollars for your deal, not just the headline rate.",
  "For gap needs rather than a deposit, look at having the seller carry more in second position (a Seller Carry-back), or Echo on a wholesale deal.",
 ],
 rqf=[
  "Real Quick Funds does EMD funding from $1,000 to $500,000 on US investment property. The fee for your deal is in our written terms.",
  "The EMD must be fully refundable, with a mutual release addendum signed by the buyer, the seller and title. Title repays the EMD plus our fee at closing, or refunds the EMD to us if the deal dies.",
  "We do not do gap or second-position gator lending, and we do not arrange it through other lenders. For gap needs, look at having the seller carry more of the price in second position (a <a href=\"/answers/what-is-a-seller-carry-back/\">Seller Carry-back</a>), or, on a wholesale deal, <a href=\"/echo/\">Echo</a>: the wholesaler raises the B-to-C price and we fund the end buyer's down payment, typically 20 to 30% of the B-to-C price, on terms up to 60 days.",
 ]),
dict(num='D-8', topic='gator', slug='gator-lending-contract', legal=True,
 q='What should a gator lending contract include?',
 answer="A gator lending contract should name the lender, the borrower, the property and the purchase contract, state the amount and exactly where it is wired (title or escrow, not a person), and spell out the fee, the due date and what happens if the deal closes, is cancelled or is delayed. It should also say who signs the mutual release and how title returns a refundable deposit. Have a local real estate attorney draft or review it.",
 meta="A gator lending contract should name the parties, property, amount, wiring destination, fee, due date, and what happens if the deal closes or is cancelled.",
 body=[
  "State usury and lending license rules can limit the fee you charge and who can lend, so check them before you sign.",
 ],
 steps=[
  "Names and contact details of the lender and the borrower.",
  "The property address and the purchase contract it funds.",
  "The amount, the title or escrow company and how wiring instructions are verified.",
  "The fee and when and how it is paid.",
  "What happens if the deal closes, is cancelled or is delayed.",
  "Who signs the mutual release, and title's instructions for returning the deposit.",
  "Signatures from everyone involved.",
 ]),
dict(num='D-9', topic='gator', slug='how-gator-lenders-make-money',
 q='How do gator lenders make money, and how much do they make?',
 answer="Gator lenders make money from the fee or profit share they charge for short-term money, usually on earnest money deposits that are repaid at closing. How much they make depends on how much capital they have, how often it comes back and how many deals fall through or get stuck. Income claims in videos and ads may not reflect typical results, so treat any specific number with caution.",
 meta="Gator lenders make money from the fee or profit share they charge for short-term money, usually on earnest money deposits that are repaid at closing.",
 body=[
  "The real risks are money tied up in a stuck deal, a deposit that turns out not to be refundable, and borrowers who do not pay.",
  'Learn how deals are vetted before you lend. Investor communities that discuss EMD funding, like the <a href="https://www.skool.com/fundinghub">Funding Hub on Skool</a>, are a good place to start. The Funding Hub is our community.',
 ]),
]
