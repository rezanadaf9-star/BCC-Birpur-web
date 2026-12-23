export const PERSON_NAME_FIELDS = ["full_name", "father_name", "mother_name"];

/** "MD  NAIM UDDIN" -> "Md Naim Uddin". Mixed-case words such as "McAdam" are kept. */
export function formatPersonName(name) {
  return name
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word) => {
      const singleCase =
        word === word.toUpperCase() || word === word.toLowerCase();
      if (!singleCase) return word;
      return word
        .toLowerCase()
        .replace(
          /(^|[-'’.(])(\p{L})/gu,
          (_, mark, letter) => mark + letter.toUpperCase(),
        );
    })
    .join(" ");
}
