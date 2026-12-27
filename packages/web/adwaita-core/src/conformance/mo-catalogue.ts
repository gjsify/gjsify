// `msgfmt pl.po`: three plural forms, one message with a context and one without. The second is
// `msgfmt --endianness=big`, which a catalogue built on another machine may be.
//
//     msgid "Open"                      msgstr "Otwórz"
//     msgctxt "state" msgid "Open"      msgstr "Otwarte"
//     msgid "{n} file" "{n} files"      msgstr "{n} plik" "{n} pliki" "{n} plików"

const bytes = (base64: string): Uint8Array => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

const LITTLE =
    '3hIElQAAAAAEAAAAHAAAADwAAAAFAAAAXAAAAAAAAABwAAAABAAAAHEAAAAKAAAAdgAAABIAAACBAAAArQAAAJQAAAAHAAAAQgEA' +
    'AAcAAABKAQAAHgAAAFIBAAABAAAABAAAAAIAAAADAAAAAAAAAABPcGVuAHN0YXRlBE9wZW4Ae259IGZpbGUAe259IGZpbGVzAENv' +
    'bnRlbnQtVHlwZTogdGV4dC9wbGFpbjsgY2hhcnNldD1VVEYtOApDb250ZW50LVRyYW5zZmVyLUVuY29kaW5nOiA4Yml0ClBsdXJh' +
    'bC1Gb3JtczogbnBsdXJhbHM9MzsgcGx1cmFsPShuPT0xID8gMCA6IG4lMTA+PTIgJiYgbiUxMDw9NCAmJiAobiUxMDA8MTAgfHwg' +
    'biUxMDA+PTIwKSA/IDEgOiAyKTsKAE90d8OzcnoAT3R3YXJ0ZQB7bn0gcGxpawB7bn0gcGxpa2kAe259IHBsaWvDs3cA';

const BIG =
    'lQQS3gAAAAAAAAAEAAAAHAAAADwAAAAFAAAAXAAAAAAAAABwAAAABAAAAHEAAAAKAAAAdgAAABIAAACBAAAArQAAAJQAAAAHAAAB' +
    'QgAAAAcAAAFKAAAAHgAAAVIAAAABAAAABAAAAAIAAAADAAAAAABPcGVuAHN0YXRlBE9wZW4Ae259IGZpbGUAe259IGZpbGVzAENv' +
    'bnRlbnQtVHlwZTogdGV4dC9wbGFpbjsgY2hhcnNldD1VVEYtOApDb250ZW50LVRyYW5zZmVyLUVuY29kaW5nOiA4Yml0ClBsdXJh' +
    'bC1Gb3JtczogbnBsdXJhbHM9MzsgcGx1cmFsPShuPT0xID8gMCA6IG4lMTA+PTIgJiYgbiUxMDw9NCAmJiAobiUxMDA8MTAgfHwg' +
    'biUxMDA+PTIwKSA/IDEgOiAyKTsKAE90d8OzcnoAT3R3YXJ0ZQB7bn0gcGxpawB7bn0gcGxpa2kAe259IHBsaWvDs3cA';

export const POLISH_MO = bytes(LITTLE);
export const POLISH_MO_BIG_ENDIAN = bytes(BIG);
