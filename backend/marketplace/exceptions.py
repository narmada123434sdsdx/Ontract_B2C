class RecordNotFound(Exception):
    pass


class WorkflowError(Exception):
    def __init__(self, detail, status_code=400):
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code
