"""``stamp`` puts the id on the first tag and leaves the rest of the HTML as it is."""

import unittest

from ux_motion import stamp


class StampTests(unittest.TestCase):
    def test_the_id_goes_right_after_the_first_tag_name(self) -> None:
        for before, after in (
            ("<p", ">hi</p>"),
            ("<br", "/>"),
            ("<p", ' title="a>b" class=\'c>d\'>hi</p>'),
            ("<my-card", '\nid="x"><p>hi</p></my-card>'),
            ("1 < 2 <!-- <b> --> <p", ">hi</p>"),
            ("<!--><p", "><!-- --></p>"),
            ("<!---><p", "><!-- --></p>"),
            ("<!-- <b> --!><p", "><!-- --></p>"),
            ("<!-- a > <b> --><p", ">hi</p>"),
            ("<!DOCTYPE html><? <b ?><p", ">hi</p>"),
            ("</x <b><p", ">hi</p>"),
        ):
            with self.subTest(html=before + after):
                self.assertEqual(stamp(before + after, 'a"b'), f'{before} data-uxm-id="a&quot;b"{after}')

    def test_html_without_a_tag_is_unchanged(self) -> None:
        for html in ("", "text", "1 < 2", "<!-- <b> -->", "<!-- <b>", "<!--" * 50_000, "</p>"):
            self.assertEqual(stamp(html, "a"), html)


if __name__ == "__main__":
    unittest.main()
