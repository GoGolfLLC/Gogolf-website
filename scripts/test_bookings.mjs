import { isHiddenBooking } from "../functions/_lib/auth.js";

let failed = 0;

function check(name, ok) {
  if (!ok) {
    failed += 1;
    console.error("FAIL", name);
  }
}

check("hides sim type ids", isHiddenBooking({ appointmentTypeID: 100546536, type: "Something else" }) && isHiddenBooking({ appointmentTypeID: "100546548", type: "Other" }));
check("hides the practice name regardless of case", isHiddenBooking({ appointmentTypeID: 1, type: "post-lesson practice - Sim 1 (30 min)" }));
check("keeps a normal simulator booking", !isHiddenBooking({ appointmentTypeID: 123, type: "Simulator Rental" }));
check("keeps a name that only contains the phrase later", !isHiddenBooking({ appointmentTypeID: 123, type: "Book Post-Lesson Practice" }));

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log("ok");
