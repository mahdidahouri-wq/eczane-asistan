class ExcelProcessingError(Exception):
    """Excel dosyası okuma veya doğrulama sırasında oluşan kullanıcı dostu hata."""

    def __init__(self, message: str, status_code: int = 400):
        self.message = message
        self.status_code = status_code
        super().__init__(self.message)
