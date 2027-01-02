# 0482. Pay goes by what the payslip says

- Status: accepted
- Date: 2027-01-03
- Topic: Money and Books
- Amends [0341](0341-payroll-through-frappe.md): points 1, 2 and 4.

## Context

The console sends a month's visit pay, holiday pay and approved expense reports to Frappe HR as Additional Salaries
([0341](0341-payroll-through-frappe.md)). HR makes payslips from them, and a payslip keeps the lines it was made with.
Any call between the two may go unanswered, a payslip may be approved or made again at any time, and two months may be
sent at once.

## Decision

1. **A person is paid by the payslip, not by the line.** What a month has paid is read from its approved payslip, by
   component. Until it is approved, it is the line that stands.
2. **An expense report belongs to one month.** Its row in `hr_reimbursements` names the month before the line is asked
   for. It leaves for another month only once Frappe answers that the first holds it neither in a payslip nor in a line,
   ten minutes or more after that line was last asked for. One statement moves all of a person's reports, or none. A row
   is never taken as proof that the line went: Frappe is asked each time.
3. **Where Frappe holds another sum than the reports come to,** they go nowhere, and Finance is told of both sums.
4. **A report is marked reimbursed** only where the approved payslip carries the sum of its person's reports.
5. **Visit pay and its arrear together are what is owed.** An arrear is what is owed above what the payslip pays. Where
   a payslip is cancelled and the month is sent again, its own line is what is owed less the arrear already out.
6. **An employee has one holiday line a month.** A Care member's is keyed by the console and their e-mail, so it is found
   where they move to another employee. One who is also a technician has the technician's alone, and Finance is told.
7. **A line with no answer is asked about at once.** Standing, it went. Where that is not answered either, Finance has a
   task, and the month is sent again.
8. **After every line the payslip is asked whether it carries it,** and Finance is told where it does not.
9. **A send keeps its claim as it goes.** It is renewed before each person, let go only by its holder, and no write to
   Frappe starts more than five minutes after it was renewed.
10. `hr_payroll_sends.refused` counts people not all of whose pay is settled, each once, and one more where the expense
    reports could not be read.

## Consequences

- No schema changes.
- A plain month asks Frappe about ten things a technician, and more in a month with a national holiday or expenses.
- The code before this reads a row as a report sent for good. Before going back to it, each person and month with rows
  not yet marked reimbursed is asked about as in point 2, and the rows that Frappe holds no more are deleted. Care's
  holiday lines under the new marker are taken back in any month not approved.
- What Finance settles by hand in Frappe is not known to the console.
