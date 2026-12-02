/// Date/time and identity formatting shared by the surfaces.
///
/// Mirrors `web/src/lib/format.ts` so the two clients phrase relative time
/// and greetings identically.
library;

/// `now` / `4m` / `2h` / `3d` / short date — with an `overdue ` prefix for
/// past due times (`overdue 40m`), matching the web client.
String relativeTime(DateTime? iso, {DateTime? now}) {
  if (iso == null) return '';
  final current = now ?? DateTime.now();
  final delta = iso.difference(current);
  final overdue = delta.isNegative;
  final abs = delta.abs();

  const minute = Duration(minutes: 1);
  const hour = Duration(hours: 1);
  const day = Duration(days: 1);

  final String magnitude;
  if (abs < minute) {
    magnitude = 'now';
  } else if (abs < hour) {
    magnitude = '${abs.inMinutes}m';
  } else if (abs < day) {
    magnitude = '${abs.inHours}h';
  } else if (abs < const Duration(days: 7)) {
    magnitude = '${abs.inDays}d';
  } else {
    magnitude = _shortDate(iso);
  }

  if (!overdue) return magnitude;
  return magnitude == 'now' ? 'due now' : 'overdue $magnitude';
}

String _shortDate(DateTime d) =>
    '${_month(d.month)} ${d.day}${d.year != DateTime.now().year ? ', ${d.year}' : ''}';

const _months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

String _month(int month) => _months[month - 1];

/// Time-aware greeting used by the Home header (`Late night` / `Good
/// morning` / `Good afternoon` / `Good evening`).
String timeOfDayGreeting([DateTime? date]) {
  final h = (date ?? DateTime.now()).hour;
  if (h < 5) return 'Late night';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/// Uppercase date kicker for the Home header, e.g. `MONDAY, DEC 1`.
String dateKicker([DateTime? date]) {
  final d = date ?? DateTime.now();
  const weekdays = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
  ];
  return '${weekdays[d.weekday - 1]}, ${_month(d.month)} ${d.day}'
      .toUpperCase();
}

/// Initials for the brand avatar (`AB`), mirroring web `initialsFor`.
String initialsFor(String? name) {
  final cleaned = (name ?? '').trim();
  if (cleaned.isEmpty) return '';
  final parts = cleaned
      .split(RegExp(r'\s+'))
      .where((p) => p.isNotEmpty)
      .toList();
  if (parts.length >= 2) {
    return (_firstRune(parts.first) + _firstRune(parts[1])).toUpperCase();
  }
  final runes = cleaned.runes.take(2).toList();
  return runes.map(String.fromCharCode).join().toUpperCase();
}

String _firstRune(String s) {
  final runes = s.runes;
  return runes.isEmpty ? '' : String.fromCharCode(runes.first);
}

/// Plain-language source label for a card type (`email` → `Email`).
String cardSourceLabel(String type) => switch (type) {
  'email' => 'Email',
  'calendar' => 'Calendar',
  'chat' => 'Chat',
  'alert' => 'Vigil',
  _ => 'Vigil',
};
