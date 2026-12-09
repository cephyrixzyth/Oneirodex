"""Candidate scoring must retain meaningful non-Latin title characters."""

from oneirodex.utils.match_scoring import normalize_for_score, score_candidate


def test_non_latin_titles_are_compared_without_losing_their_characters():
    assert normalize_for_score('星のカービィ') == '星のカービィ'
    assert score_candidate('星のカービィ', '星のカービィ') == 1.0
    assert score_candidate('星のカービィ', '星のカービィ 2') < 0.92


def test_unicode_composed_and_decomposed_title_forms_match():
    assert score_candidate('Pokémon', 'Poke\u0301mon') == 1.0


def test_combining_marks_remain_part_of_non_latin_titles():
    assert normalize_for_score('कला') != normalize_for_score('कल')
