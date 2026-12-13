// World Marathon Majors. Set done: true and add date (YYYY-MM-DD) and time when you finish one.
window.MAJORS = [
  { code: "TYO", city: "Tokyo",    month: "March",     done: false },
  { code: "BOS", city: "Boston",   month: "April",     done: false },
  { code: "LDN", city: "London",   month: "April",     done: false },
  { code: "SYD", city: "Sydney",   month: "August",    done: false },
  { code: "BER", city: "Berlin",   month: "September", done: false },
  { code: "CHI", city: "Chicago",  month: "October",   done: true, date: "2025-10-12", time: "4:21:05" },
  { code: "NYC", city: "New York", month: "November",  done: false }
];

// Bucket list marathons that aren't majors. Same fields. Leave [] to hide the row.
window.BUCKET_MARATHONS = [
  { code: "SMP", city: "Sample City", name: "Sample Marathon", month: "Late Oct", done: false },
  { code: "BAY", city: "Bay Town",    name: "Bay Marathon",    month: "Early Dec", done: false }
];
