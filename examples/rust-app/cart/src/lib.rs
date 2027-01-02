pub fn total(prices: &[u64]) -> u64 {
    prices.iter().sum()
}

#[cfg(test)]
mod tests {
    use super::total;

    #[test]
    fn adds_the_prices_up() {
        assert_eq!(total(&[2, 3]), 5);
    }
}
