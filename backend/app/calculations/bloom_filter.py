"""A Bloom filter: a small set that never forgets a word, but may think it has seen one that it hasn't."""

import hashlib
import math
from collections.abc import Iterator


class BloomFilter:
    def __init__(self, capacity: int, error_rate: float = 0.001):
        """`error_rate` is how often a new word is taken for a known one, once `capacity` words are in."""
        self.capacity = capacity
        self.count = 0
        self._size = math.ceil(-capacity * math.log(error_rate) / math.log(2) ** 2)
        self._hashes = max(1, round(self._size / capacity * math.log(2)))
        self._bits = bytearray(self._size // 8 + 1)

    def _places(self, word: str) -> Iterator[int]:
        """Two halves of one hash make as many hashes as are needed."""
        digest = hashlib.blake2b(word.encode(), digest_size=16).digest()
        first, second = int.from_bytes(digest[:8]), int.from_bytes(digest[8:]) | 1
        return ((first + number * second) % self._size for number in range(self._hashes))

    def add(self, word: str) -> None:
        for place in self._places(word):
            self._bits[place // 8] |= 1 << place % 8
        self.count += 1

    def __contains__(self, word: str) -> bool:
        """False is certain. True means probably."""
        return all(self._bits[place // 8] >> place % 8 & 1 for place in self._places(word))
