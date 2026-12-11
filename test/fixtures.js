'use strict';

// Small, hand-checkable fixtures used by the test suite. They are intentionally
// short so that every expected value can be verified by reading the sequence.
const fixtures = {
  // 50% GC: 4 A/T and 4 G/C out of 16 canonical bases.
  plainDna: 'ACGTACGTACGTACGT',

  // Same composition with two ambiguous bases: GC must stay at 50% because the
  // denominator is the number of canonical bases, not the raw length.
  ambiguousDna: 'ACGTACGTNNACGTACGT',

  // ATG (start) + 10 x AAA (K) + TAA (stop) -> 11 aa of coding sequence, which
  // is above the analyser lower bound of 10 aa for a minimum ORF length.
  simpleOrf: `ATG${'AAA'.repeat(10)}TAA`,

  // Two nested ATG codons sharing one stop codon. The scanner must keep only
  // the longest start candidate for that stop, so this yields a single 12 aa
  // ORF instead of two overlapping ones.
  nestedOrf: `ATGATG${'AAA'.repeat(10)}TAA`,

  // mRNA-style record: the same reading frame written with U instead of T.
  rnaOrf: `AUG${'AAA'.repeat(10)}UAA`,

  // EcoRI is GAATTC; this sequence contains it exactly once.
  ecoRiSite: 'AAAAAAAAAGAATTCTTTTTTTTT',

  // p53 isoform a (NP_000537.3), 393 aa. Reference values: 43,653.2 Da and
  // pI 6.33 under the average-pKa approximation used by the analyser.
  p53: 'MEEPQSDPSVEPPLSQETFSDLWKLLPENNVLSPLPSQAMDDLMLSPDDIEQWFTEDPGPDEAPRMPE'
    + 'AAPPVAPAPAAPTPAAPAPAPSWPLSSSVPSQKTYQGSYGFRLGFLHSGTAKSVTCTYSPALNKMFCQ'
    + 'LAKTCPVQLWVDSTPPPGTRVRAMAIYKQSQHMTEVVRRCPHHERCSDSDGLAPPQHLIRVEGNLRVE'
    + 'YLDDRNTFRHSVVVPYEPPEVGSDCTTIHYNYMCNSSCMGGMNRRPILTIITLEDSSGNLLGRNSFEV'
    + 'RVCACPGRDRRTEEENLRKKGEPHHELPPGSTKRALPNNTSSSPQPKKKPLDGEYFTLQIRGRERFE'
    + 'MFRELNEALELKDAQAGKEPGGSRAHSSHLKSKKGQSTSRHKKLMFKTEGPDSD'
};

module.exports = fixtures;
