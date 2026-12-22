export const httpError=(status,message)=>{
    const error=new Error(message)
    error.code="BRAINCELL_HTTP_ERROR"
    error.status=status
    error.data={message}
    return error
}
